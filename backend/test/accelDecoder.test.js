// Accelerometer node (FPort 20): node test/accelDecoder.test.js
const assert = require('assert');
process.env.CHUNK_PARTIAL_TIMEOUT_SECONDS = '0';
delete process.env.ACCEL_FPORT;
const { decodeAccelPacket, accelFPort, TOTAL, PER_AXIS } = require('../src/decoders/accelDecoder.js');

// RAW12 packets of up to `per` samples: byte0 = last | raw | seq, start index, S0, then the samples two in every 3 bytes
function rawPackets(samples, per) {
  const out = [];
  for (let start = 0, seq = 0; start < samples.length; start += per, seq++) {
    const n = Math.min(per, samples.length - start);
    const last = start + n >= samples.length;
    const s0 = samples[start];
    const buf = [(last ? 0x80 : 0) | 0x40 | (seq & 0x3f), (start >> 4) & 0xff, ((start & 0x0f) << 4) | (s0 >> 8), s0 & 0xff];
    const rest = samples.slice(start + 1, start + n);
    for (let i = 0; i + 1 < rest.length; i += 2) buf.push(rest[i] >> 4, ((rest[i] & 0x0f) << 4) | (rest[i + 1] >> 8), rest[i + 1] & 0xff);
    if (rest.length % 2) buf.push(rest[rest.length - 1] >> 8, rest[rest.length - 1] & 0xff);
    out.push(Buffer.from(buf).toString('base64'));
  }
  return out;
}

// the formula of the node, written independently of the decoder
function expected(values) {
  const mg = values.map((v) => Math.round((v - 2048) * 1.953));
  return { mg, rmsPeak: Math.round(Math.sqrt(mg.reduce((s, v) => s + v * v, 0) / mg.length) * 1.4141) };
}

assert.strictEqual(accelFPort(), 20);
process.env.ACCEL_FPORT = '25'; assert.strictEqual(accelFPort(), 25);
process.env.ACCEL_FPORT = 'x'; assert.strictEqual(accelFPort(), 20);
delete process.env.ACCEL_FPORT;
console.log('ok  ACCEL_FPORT defaults to 20');

const samples = Array.from({ length: TOTAL }, (_, i) => (i < PER_AXIS ? 2148 + (i % 7) : i < 2 * PER_AXIS ? 1998 - (i % 5) : 2048 + ((i * 13) % 40) - 20));

{ // a full dataset, packets in order
  let r;
  rawPackets(samples, 99).forEach((p) => { r = decodeAccelPacket('acc1', p); });
  assert.strictEqual(r.kind, 'dataset');
  assert.deepStrictEqual(r.samples, samples);
  const a = r.accelerometer;
  assert.strictEqual(a.unit, 'mg');
  assert.strictEqual(a.axes.x.count, 1366); assert.strictEqual(a.axes.y.count, 1366); assert.strictEqual(a.axes.z.count, 1364);
  for (const [k, from, to] of [['x', 0, PER_AXIS], ['y', PER_AXIS, 2 * PER_AXIS], ['z', 2 * PER_AXIS, TOTAL]]) {
    const e = expected(samples.slice(from, to));
    assert.deepStrictEqual(a.axes[k].mg, e.mg, `${k} mg`);
    assert.strictEqual(a.axes[k].rmsPeak, e.rmsPeak, `${k} rmsPeak`);
  }
  console.log('ok  4096 samples are split into X / Y / Z in mg with their rmsPeak');
}

{ // packets in any order, one of them twice
  const pk = rawPackets(samples, 99);
  const order = [...pk].reverse(); order.splice(3, 0, order[2]);
  let r;
  order.forEach((p) => { r = decodeAccelPacket('acc2', p); });
  assert.strictEqual(r.kind, 'dataset');
  assert.deepStrictEqual(r.samples, samples);
  assert.ok(r.accelerometer);
  console.log('ok  packets out of order or twice still give the dataset');
}

{ // a lost packet: no dataset, no axes
  const pk = rawPackets(samples, 99); pk.splice(10, 1);
  let r;
  pk.forEach((p) => { r = decodeAccelPacket('acc3', p); });
  assert.strictEqual(r.kind, 'chunk');
  assert.strictEqual(r.accelerometer, undefined);
  console.log('ok  a lost packet leaves no dataset');
}

{ // a dataset of another size keeps its samples and a warning, no axes
  let r;
  rawPackets(samples.slice(0, 1000), 99).forEach((p) => { r = decodeAccelPacket('acc4', p); });
  assert.strictEqual(r.kind, 'dataset');
  assert.strictEqual(r.accelerometer, undefined);
  assert.ok(/expected 4096/.test(r.warning));
  console.log('ok  a dataset with another size gets a warning, no axes');
}

assert.ok(decodeAccelPacket('acc5', Buffer.from([1, 2]).toString('base64')).error);
console.log('ok  a too short packet is an error');
console.log('accelDecoder.test.js: all checks passed');
