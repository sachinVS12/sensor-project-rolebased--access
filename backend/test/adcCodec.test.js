// adc_codec packets (node firmware adc_codec.c): node test/adcCodec.test.js
// The encoder below is a line-by-line port of AdcCodec_EncodePacket, so the decoder is tested against the firmware's logic.
const assert = require('assert');
delete process.env.CHUNK_FORMAT;   // adc is the default
process.env.CHUNK_PARTIAL_TIMEOUT_SECONDS = '0';
const { decodeChunkPacket, flushIncomplete } = require('../src/decoders/chunkDecoder.js');

const MASK = 0x0fff, HDR = 4, MODE_RAW12 = 1, MODE_DELTA = 3;
const rawCapacity = (maxPayload) => 1 + 2 * Math.floor((maxPayload - HDR) / 3);
function packRaw12(s, from, m, out) {
  const pairs = Math.floor(m / 2);
  for (let i = 0; i < pairs; i++) {
    const a = s[from + 2 * i] & MASK, b = s[from + 2 * i + 1] & MASK;
    out.push(a >> 4, ((a & 0x0f) << 4) | (b >> 8), b & 0xff);
  }
  if (m & 1) { const a = s[from + m - 1] & MASK; out.push(a >> 8, a & 0xff); }
}
function encodeDelta8(s, total, start, maxData, data) {
  let prev = s[start] & MASK, i = start + 1;
  while (i < total) {
    const curr = s[i] & MASK, diff = curr - prev;
    const q = diff >= 0 ? (diff + 1) >> 1 : -((-diff + 1) >> 1);
    if (q >= -127 && q <= 127) {
      if (data.length + 1 > maxData) break;
      data.push(q & 0xff);
      prev += q * 2; if (prev < 0) prev = 0; if (prev > 4095) prev = 4095;
    } else {
      if (data.length + 3 > maxData) break;
      data.push(0x80, (curr >> 8) & 0x0f, curr & 0xff);
      prev = curr;
    }
    i++;
  }
  return i - start;
}
function encodePacket(samples, total, start, seq, mode, maxPayload = 222) {
  const remaining = total - start, s0 = samples[start] & MASK;
  let pktMode = 1, n = 0, payload = [];
  if (mode === MODE_DELTA) {
    n = encodeDelta8(samples, total, start, maxPayload - HDR, payload);
    if (n > 1) pktMode = 0;
  }
  if (pktMode === 1) {
    n = Math.min(remaining, rawCapacity(maxPayload));
    payload = []; packRaw12(samples, start + 1, n - 1, payload);
  }
  const head = [((start + n === total) ? 0x80 : 0) | (pktMode ? 0x40 : 0) | (seq & 0x3f), start >> 4, ((start & 0x0f) << 4) | (s0 >> 8), s0 & 0xff];
  return { bytes: Buffer.from([...head, ...payload]), consumed: n };
}
function encodeBurst(samples, mode, maxPayload) {
  const packets = []; let start = 0, seq = 0;
  while (start < samples.length) { const p = encodePacket(samples, samples.length, start, seq++, mode, maxPayload); packets.push(p.bytes); start += p.consumed; }
  return packets;
}
const send = (dev, buf, port = 2) => decodeChunkPacket(dev, port, buf.toString('base64'));
const maxErr = (a, b) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);

const smooth = Array.from({ length: 4096 }, (_, i) => Math.round(2048 + 2000 * Math.sin(i / 20)) & MASK);

// ---- RAW12: exact, 29 packets of 145 samples ----
{
  const pk = encodeBurst(smooth, MODE_RAW12); assert.strictEqual(pk.length, 29);
  let r; pk.forEach((p, i) => { r = send('raw', p); if (i < 28) { assert.strictEqual(r.kind, 'chunk'); assert.strictEqual(r.header.type, 'raw12'); } });
  assert.strictEqual(r.kind, 'dataset'); assert.deepStrictEqual(r.samples, smooth); assert.strictEqual(r.sampleCount, 4096);
  assert.strictEqual(r.chunkCount, 29); assert.strictEqual(r.warning, undefined);
  assert.strictEqual(r.chunks.reduce((n, c) => n + c.sampleCount, 0), 4096);
  console.log('ok  RAW12: 29 packets -> 4096 samples, exact');
}

// ---- DELTA: 19 packets, values rebuilt like the node (within 1 count of the original) ----
{
  const pk = encodeBurst(smooth, MODE_DELTA); assert.strictEqual(pk.length, 19);
  let r; pk.forEach((p, i) => { r = send('delta', p); if (i < 18) assert.strictEqual(r.header.type, 'delta'); });
  assert.strictEqual(r.kind, 'dataset'); assert.strictEqual(r.sampleCount, 4096); assert.strictEqual(r.chunkCount, 19);
  assert.ok(maxErr(r.samples, smooth) <= 1, 'DELTA error is at most 1 count');
  // every packet start is exact (S0 anchor)
  let pos = 0; r.chunks.forEach((c) => { assert.strictEqual(r.samples[pos], smooth[pos]); pos += c.sampleCount; });
  console.log('ok  DELTA: 19 packets -> 4096 samples, max error', maxErr(r.samples, smooth));
}

// ---- DELTA with jumps (escape bytes), noise and clipping at 0 / 4095 ----
{
  let x = 12345; const rnd = () => (x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const wild = Array.from({ length: 4096 }, (_, i) => (i % 50 === 0 ? Math.floor(rnd() * 4096) : i % 7 === 0 ? (rnd() < 0.5 ? 0 : 4095) : Math.round(2048 + 1500 * Math.sin(i / 5) + rnd() * 30)) & MASK);
  const pk = encodeBurst(wild, MODE_DELTA); let r; pk.forEach((p) => { r = send('wild', p); });
  assert.strictEqual(r.kind, 'dataset'); assert.strictEqual(r.sampleCount, 4096); assert.ok(maxErr(r.samples, wild) <= 1, 'max error ' + maxErr(r.samples, wild));
  assert.ok(pk.some((p) => p.includes(0x80)), 'the test signal does use escapes');
  console.log('ok  DELTA with escapes: max error', maxErr(r.samples, wild), `(${pk.length} packets)`);
}

// ---- odd number of samples (RAW12 last packet with a 2-byte single sample) and a tiny burst ----
{
  for (const total of [1, 2, 3, 146, 147, 300, 4095]) {
    const s = smooth.slice(0, total); let r; encodeBurst(s, MODE_RAW12).forEach((p) => { r = send('odd' + total, p); });
    assert.strictEqual(r.kind, 'dataset', 'total ' + total); assert.deepStrictEqual(r.samples, s, 'total ' + total);
    assert.strictEqual(r.warning, `Dataset has ${total} samples, expected 4096`);
  }
  console.log('ok  odd and short bursts');
}

// ---- progress estimate before the last packet ----
{
  const pk = encodeBurst(smooth, MODE_DELTA);
  const r0 = send('prog', pk[0]);
  assert.strictEqual(r0.totalChunksEstimated, true); assert.strictEqual(r0.receivedChunks, 1);
  assert.ok(r0.totalChunks >= 18 && r0.totalChunks <= 20, 'estimate ' + r0.totalChunks);
  pk.slice(1, 10).forEach((p) => send('prog', p));
  const rl = send('prog', pk[10]); assert.strictEqual(rl.header.chunk, 10);
  console.log('ok  progress estimate:', r0.totalChunks, 'packets expected');
}

// ---- out of order + duplicate ----
{
  const pk = encodeBurst(smooth, MODE_RAW12); const order = [...pk.keys()].reverse();
  let last, dup; order.forEach((i, n) => { last = send('ooo', pk[i]); if (n === 3) dup = send('ooo', pk[i]); });
  assert.strictEqual(dup.duplicate, true); assert.strictEqual(last.kind, 'dataset'); assert.deepStrictEqual(last.samples, smooth);
  console.log('ok  out-of-order + duplicate packet');
}

// ---- lost packet: stays unfinished, then partial (timeout flush and new burst) ----
{
  const pk = encodeBurst(smooth, MODE_RAW12);
  pk.forEach((p, i) => { if (i !== 5) send('lost', p); });
  const part = flushIncomplete('lost', 'timeout');
  assert.strictEqual(part.kind, 'partial'); assert.strictEqual(part.datasetKind, 'adc'); assert.strictEqual(part.reason, 'timeout');
  assert.deepStrictEqual(part.missingChunks, ['725-869']); assert.strictEqual(part.missingSamples, 145);
  assert.strictEqual(part.receivedChunks, 28); assert.strictEqual(part.lastPacketSeen, true); assert.strictEqual(part.sampleCount, 4096 - 145);
  assert.strictEqual(part.samples, undefined); assert.strictEqual(part.avg, undefined);

  // last packet lost -> the tail is reported as missing
  pk.slice(0, 20).forEach((p) => send('lost2', p));
  const p2 = flushIncomplete('lost2'); assert.strictEqual(p2.lastPacketSeen, false); assert.deepStrictEqual(p2.missingChunks, ['2900-4095']);

  // a new burst (sample 0 again) before the old one finished
  pk.slice(0, 10).forEach((p) => send('lost3', p));
  const r = send('lost3', pk[0]);
  assert.strictEqual(r.previousIncomplete, true); assert.strictEqual(r.discardedPartial.reason, 'new-dataset'); assert.strictEqual(r.discardedPartial.receivedChunks, 10);
  assert.strictEqual(flushIncomplete('nothing-here'), null);
  console.log('ok  partial datasets (lost packet, lost last packet, new burst first)');
}

// ---- bad packets ----
{
  assert.match(send('bad', Buffer.from([1, 2, 3])).error, /too short/);
  assert.strictEqual(send('bad2', Buffer.from([0x40 | 0x80, 0, 0, 5, 0x00, 0x07])).samples.length, 2);            // 2 payload bytes = one trailing sample: valid
  assert.match(send('bad', Buffer.from([0x40, 0, 0, 5, 1])).error, /not valid/);
  assert.match(send('bad', Buffer.from([0x00, 0, 0, 5])).error, /no payload/);                                      // delta with nothing
  assert.match(send('bad', Buffer.from([0x00, 0, 0, 5, 0x80, 0x01])).error, /escape/);                              // cut escape
  assert.match(send('bad', Buffer.from([0x40, 0xff, 0xf0, 5, 1, 2, 3, 4, 5, 6])).error, /past the 4096/);           // starts at 4095, 3+ samples
  assert.match(decodeChunkPacket('bad', 7, 'AAAA').error, /Unhandled FPort 7/);
  console.log('ok  bad packets are reported, not crashed');
}

// ---- header fields ----
{
  const s = smooth.slice(0, 200); const p = encodePacket(s, 200, 0, 70, MODE_RAW12);   // seq 70 -> low 6 bits = 6
  const r = send('hdr', p.bytes);
  assert.strictEqual(r.header.seq, 6); assert.strictEqual(r.header.startIdx, 0); assert.strictEqual(r.header.s0, s[0]); assert.strictEqual(r.header.isLast, false);
  assert.strictEqual(r.header.hex, p.bytes.subarray(0, 4).toString('hex'));
  const q = encodePacket(smooth, 4096, 3000, 1, MODE_RAW12); const r2 = send('hdr2', q.bytes);
  assert.strictEqual(r2.header.startIdx, 3000); assert.strictEqual(r2.chunkSamples.length, 145);
  console.log('ok  header fields (seq, start index, S0, is_last)');
}

// ---- legacy format still selectable ----
{
  process.env.CHUNK_FORMAT = 'legacy';
  const r = decodeChunkPacket('leg', 2, Buffer.from([0, 1, 0, 1, 0, 2, 0]).toString('base64'));
  assert.deepStrictEqual(r.samples, [1, 2]); assert.strictEqual(r.datasetKind, 'single');
  delete process.env.CHUNK_FORMAT;
  console.log('ok  CHUNK_FORMAT=legacy keeps the old format');
}
console.log('adcCodec.test.js: all checks passed');
