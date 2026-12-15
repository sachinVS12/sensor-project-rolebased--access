// ─── ADC codec packets (node firmware adc_codec.c: AdcCodec_EncodePacket) ───
// Every uplink is self-contained: a 4-byte header, then the payload.
//
//   byte 0   bit 7     is_last      1 = this packet ends the burst
//            bit 6     payload mode 0 = DELTA, 1 = RAW12
//            bits 5..0 seq_id       packet counter (low 6 bits)
//   byte 1   start_idx[11:4]       index of the first sample of this packet
//   byte 2   start_idx[3:0] << 4 | S0[11:8]
//   byte 3   S0[7:0]               the first sample (exact 12-bit anchor)
//   byte 4+  payload
//
// RAW12 payload: the samples AFTER S0, two in every 3 bytes (a >> 4, (a & 0x0F) << 4 | b >> 8, b & 0xFF).
//                An odd last sample takes 2 bytes (a >> 8, a & 0xFF). A packet with only S0 has no payload.
// DELTA payload: one byte per sample after S0. A signed byte q means  value = previous + 2 * q  (1 LSB = 2 ADC counts),
//                clamped to 0..4095, where "previous" is the value rebuilt here (the node tracks the same, so
//                the error never builds up). 0x80 is the escape: the next 2 bytes (high nibble, low byte) are the
//                exact 12-bit value, and it becomes "previous". Rebuilt values are within 1 count of the original.
//
// A packet carries its own position (start_idx), so packets may arrive in any order or twice. The burst is complete
// when the is_last packet has arrived and every sample from 0 up to its end is there. The number of packets is not
// sent (DELTA packets hold different numbers of samples), so before the end it is an estimate (totalChunksEstimated).
//
// Settings (backend/.env): CHUNK_ADC_SAMPLES = samples in one burst (default 4096), used for the progress estimate
// and the "expected" warning.
const HEADER_SIZE = 4;
const MAX_SAMPLES = 4096;
const ESCAPE_BYTE = 0x80;

const sessions = {}; // devEui -> { samples[], filled, packets: Map(start -> packet), total, lastChunkAt, lastMode }

function expectedSamples() {
  const n = Number(process.env.CHUNK_ADC_SAMPLES);
  return Number.isInteger(n) && n >= 1 && n <= MAX_SAMPLES ? n : MAX_SAMPLES;
}

function statsOf(samples) {
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  for (const v of samples) {
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
  }
  return { min, max, avg: Number((sum / samples.length).toFixed(2)) };
}

// RAW12: the samples after S0
function unpackRaw12(data) {
  const rem = data.length % 3;
  if (rem === 1) return { error: `RAW12 payload length ${data.length} is not valid (3 bytes per 2 samples, or 2 bytes for a last single sample)` };
  const out = [];
  const whole = data.length - rem;
  for (let i = 0; i < whole; i += 3) {
    out.push((data[i] << 4) | (data[i + 1] >> 4), ((data[i + 1] & 0x0f) << 8) | data[i + 2]);
  }
  if (rem === 2) out.push(((data[whole] << 8) | data[whole + 1]) & 0x0fff);
  return { samples: out };
}

// DELTA: the samples after S0, rebuilt from the anchor exactly like the node does
function unpackDelta(data, s0) {
  if (data.length === 0) return { error: "DELTA packet has no payload" };
  const out = [];
  let prev = s0;
  for (let i = 0; i < data.length; ) {
    if (data[i] === ESCAPE_BYTE) {
      if (i + 2 >= data.length) return { error: "DELTA packet ends inside an escape (3-byte) value" };
      prev = ((data[i + 1] & 0x0f) << 8) | data[i + 2];
      i += 3;
    } else {
      const q = data[i] > 127 ? data[i] - 256 : data[i];
      prev += q * 2;
      if (prev < 0) prev = 0;
      if (prev > 4095) prev = 4095;
      i += 1;
    }
    out.push(prev);
  }
  return { samples: out };
}

// how far the burst is: packets received, estimated packets in total, and whether that number is exact
function progressOf(s) {
  const received = s.packets.size;
  const known = s.total !== null;
  const target = known ? s.total : Math.max(expectedSamples(), s.filled + 1);
  const missing = Math.max(0, target - s.filled);
  const avg = s.filled / Math.max(1, received);
  const totalChunks = received + (missing > 0 ? Math.max(1, Math.ceil(missing / avg)) : 0);
  return { received, totalChunks, target, missing };
}

// "a-b" ranges (sample numbers, 0-based, inclusive) with no data yet, up to target
function missingRanges(s, target) {
  const ranges = [];
  let from = null;
  for (let i = 0; i <= target; i++) {
    const gap = i < target && s.samples[i] === null;
    if (gap && from === null) from = i;
    if (!gap && from !== null) {
      ranges.push(from === i - 1 ? `${from}` : `${from}-${i - 1}`);
      from = null;
    }
  }
  return ranges;
}

// the packets as chunks: ordered by start; a chunk runs up to where the next one starts, so the chunks always add up to the samples
function tileList(s) {
  const starts = [...s.packets.keys()].sort((a, b) => a - b);
  return starts.map((start, i) => {
    const end = i + 1 < starts.length ? starts[i + 1] : s.total;
    return { index: i, sampleCount: end - start, receivedAt: s.packets.get(start).receivedAt, startIndex: start };
  });
}

function isComplete(s) {
  if (s.total === null || s.filled < s.total) return false;
  for (let i = 0; i < s.total; i++) if (s.samples[i] === null) return false;
  return true;
}

function buildPartial(s, reason) {
  const { received, totalChunks, target } = progressOf(s);
  const partialSamples = s.samples.filter((v) => v !== null);
  const starts = [...s.packets.keys()].sort((a, b) => a - b);
  const missing = missingRanges(s, target);
  return {
    kind: "partial",
    partial: true,
    reason, // "new-dataset" (next burst started first) or "timeout" (no packet for a while)
    datasetKind: "adc",
    sampleBits: 12,
    header: { type: s.lastMode, total: totalChunks },
    receivedChunks: received,
    totalChunks,
    totalChunksEstimated: s.total === null,
    receivedChunkList: starts.map((_, i) => i),
    chunks: starts.map((start, i) => ({ index: i, sampleCount: s.packets.get(start).count, receivedAt: s.packets.get(start).receivedAt, startIndex: start })),
    missingChunks: missing, // sample ranges with no data, e.g. "1024-1242" (the node's packets are not numbered)
    missingSamples: Math.max(0, target - s.filled),
    lastPacketSeen: s.total !== null,
    sampleCount: partialSamples.length,
    partialSamples,
    stats: partialSamples.length ? statsOf(partialSamples) : null,
    lastChunkAt: new Date(s.lastChunkAt).toISOString(),
  };
}

function flushIncompleteAdc(devEui, reason = "timeout") {
  const s = sessions[devEui];
  if (!s || isComplete(s)) return null;
  delete sessions[devEui];
  return buildPartial(s, reason);
}

function decodeAdcPacket(devEui, buf) {
  const hex = buf.toString("hex");
  if (buf.length < HEADER_SIZE) return { error: `Payload too short (${buf.length} bytes, the header is ${HEADER_SIZE})`, hex };

  const isLast = (buf[0] & 0x80) !== 0;
  const mode = (buf[0] & 0x40) !== 0 ? "raw12" : "delta";
  const seq = buf[0] & 0x3f;
  const startIdx = (buf[1] << 4) | (buf[2] >> 4);
  const s0 = ((buf[2] & 0x0f) << 8) | buf[3];
  const data = buf.subarray(HEADER_SIZE);

  const rest = mode === "raw12" ? unpackRaw12(data) : unpackDelta(data, s0);
  if (rest.error) return { error: rest.error, hex };
  const chunkSamples = [s0, ...rest.samples];
  const n = chunkSamples.length;
  if (startIdx + n > MAX_SAMPLES) {
    return { error: `Packet covers samples ${startIdx} to ${startIdx + n - 1}, past the ${MAX_SAMPLES}-sample burst`, hex };
  }

  // a new burst starts when sample 0 arrives again
  let s = sessions[devEui];
  let previousIncomplete = false;
  let discardedPartial = null;
  if (!s || (startIdx === 0 && s.packets.has(0))) {
    previousIncomplete = !!s && !isComplete(s);
    if (previousIncomplete) discardedPartial = buildPartial(s, "new-dataset");
    s = sessions[devEui] = { samples: new Array(MAX_SAMPLES).fill(null), filled: 0, packets: new Map(), total: null, lastChunkAt: Date.now(), lastMode: mode };
  }
  s.lastChunkAt = Date.now();
  s.lastMode = mode;

  const duplicate = s.packets.has(startIdx); // a resent packet just overwrites
  chunkSamples.forEach((v, i) => {
    if (s.samples[startIdx + i] === null) s.filled++;
    s.samples[startIdx + i] = v;
  });
  s.packets.set(startIdx, { start: startIdx, count: n, mode, seq, receivedAt: new Date().toISOString() });
  if (isLast) s.total = startIdx + n;

  const complete = isComplete(s);
  const order = [...s.packets.keys()].sort((a, b) => a - b).indexOf(startIdx); // chunk number: position among the packets by start
  const progress = progressOf(s);

  const result = {
    kind: complete ? "dataset" : "chunk",
    datasetKind: "adc",
    sampleBits: 12,
    header: {
      hex: buf.subarray(0, HEADER_SIZE).toString("hex"),
      type: mode, // "delta" or "raw12"
      total: progress.totalChunks,
      chunk: order,
      seq,
      startIdx,
      isLast,
      s0,
    },
    chunkSamples,
    chunksReceived: progress.received,
    receivedChunks: progress.received,
    totalChunks: progress.totalChunks,
    totalChunksEstimated: !complete && s.total === null,
    samplesReceived: s.filled,
    duplicate,
    previousIncomplete,
    previousMissing: discardedPartial ? discardedPartial.missingChunks.length : 0,
    discardedPartial, // taken out again by uplink.service (saved as its own "partial" row)
    battery: null, // not sent by the node
    hex,
  };

  if (complete) {
    const samples = s.samples.slice(0, s.total);
    const { min, max, avg } = statsOf(samples);
    result.samples = samples;
    result.sampleCount = samples.length;
    result.chunks = tileList(s); // every packet in sample order: sampleCount values each, so samples = chunk 0 + chunk 1 + ...
    result.chunkCount = result.chunks.length;
    result.receivedChunks = result.chunkCount;
    result.totalChunks = result.chunkCount;
    result.header.total = result.chunkCount;
    result.min = min;
    result.max = max;
    result.avg = avg;
    if (samples.length !== expectedSamples()) result.warning = `Dataset has ${samples.length} samples, expected ${expectedSamples()}`;
    delete sessions[devEui];
  }
  return result;
}

function printAdcResult(deviceName, devEui, r) {
  const line = "━".repeat(63);
  const hdrHex = r.header.hex.match(/../g).join(" ");
  console.log(line);
  console.log(`📦 PACKET RECEIVED - ${deviceName} (${devEui})`);
  console.log(line);
  console.log(`HEADER (4 B)  : ${hdrHex}`);
  console.log(`  Mode        : ${r.header.type === "delta" ? "DELTA" : "RAW12"}${r.header.isLast ? "  (last packet)" : ""}`);
  console.log(`  Sequence    : ${r.header.seq}`);
  console.log(`  Start sample: ${r.header.startIdx}  (S0 = ${r.header.s0})`);
  console.log(`Samples       : ${r.chunkSamples.length} in this packet, ${r.samplesReceived} so far`);
  console.log(`Battery       : N/A (not sent by node)`);
  console.log(`Chunk samples : [${r.chunkSamples.join(", ")}]`);
  console.log(
    `Progress      : ${r.receivedChunks}/${r.totalChunks}${r.totalChunksEstimated ? " (total estimated)" : ""} packet(s)` +
      (r.duplicate ? "  (duplicate packet, overwritten)" : ""),
  );
  if (r.previousIncomplete) {
    console.log(`⚠️  Previous burst was incomplete (${r.previousMissing} gap(s)) and was saved as partial`);
  }
  if (r.kind === "dataset") {
    console.log(line);
    console.log(`✅ DATASET COMPLETE - ${deviceName} (${devEui})`);
    console.log(line);
    console.log(`Samples       : ${r.sampleCount} in ${r.chunkCount} packets`);
    if (r.warning) console.log(`⚠️  ${r.warning}`);
    console.log(`Stats         : min=${r.min} | max=${r.max} | avg=${r.avg}`);
    console.log(`All Samples   : [${r.samples.join(", ")}]`);
  }
  console.log(line);
}

module.exports = { decodeAdcPacket, flushIncompleteAdc, printAdcResult, HEADER_SIZE };
