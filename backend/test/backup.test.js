// Database backup: the summary for the charts and the streamed JSON download. Run: node test/backup.test.js
const Module = require('module');
const path = require('path');
const assert = require('assert');
const fs = require('fs');

const src = (...p) => path.join(__dirname, '..', 'src', ...p);
const DAY = 24 * 60 * 60 * 1000;
const today = Math.floor(Date.now() / DAY) * DAY;

// a fake model: its records, and the few calls the controller makes
const rowsOf = (docs) => (async function* () { for (const d of docs) yield d; })();
const makeModel = (docs, { size = 1000, sizeFails = false } = {}) => ({
  estimatedCount: async () => docs.length,
  dataSize: async () => { if (sizeFails) throw new Error('no stats'); return size; },
  newest: async (f) => (docs.length ? docs[docs.length - 1][f] : null),
  iterate: () => rowsOf(docs),
  list: async () => docs,   // the gateways, for the names in the charts
});

const gateways = [
  { _id: 'g1', gatewayName: 'Gate A', gatewayEui: 'AA:BB:CC:DD:EE:FF:00:11', createdAt: new Date('2026-11-01T00:00:00Z') },
  { _id: 'g2', gatewayName: 'Gate B', gatewayEui: 'aabbccddeeff0022', createdAt: new Date('2026-11-02T00:00:00Z') },
];
const devices = [{ _id: 'n1', deviceName: 'node1', devEui: '0011223344556677', createdAt: new Date('2026-11-03T00:00:00Z') }];
const admins = [{ _id: 'u1', username: 'admin', fullName: 'Admin User', theme: 'midnight-dark', updatedAt: new Date('2026-12-01T00:00:00Z') }];
const uplinks = [
  { _id: 's1', devEui: '0011223344556677', deviceName: 'node1', gatewayId: 'aabbccddeeff0011', timestamp: new Date(today - DAY) },
  { _id: 's2', devEui: '0011223344556677', deviceName: 'node1', gatewayId: 'aabbccddeeff0011', timestamp: new Date(today) },
];

// the three chart queries of the SensorData model (an empty set when `empty`)
function charts(empty = false) {
  if (empty) return { countPerDay: async () => [], countPerGateway: async () => [], topDevices: async () => [] };
  return {
    countPerDay: async () => [{ day: new Date(today - DAY).toISOString().slice(0, 10), count: 7 }, { day: new Date(today).toISOString().slice(0, 10), count: 3 }],
    countPerGateway: async () => [{ gatewayId: 'AA:BB:CC:DD:EE:FF:00:11', count: 4 }, { gatewayId: 'aabbccddeeff0011', count: 6 }, { gatewayId: 'ffeeddccbbaa9988', count: 1 }],
    topDevices: async () => [{ devEui: '0011223344556677', name: 'node1', count: 10 }, { devEui: '8899aabbccddeeff', name: '', count: 2 }],
  };
}

const models = {
  '../models/Gateway': makeModel(gateways),
  '../models/Node': makeModel(devices, { sizeFails: true }),
  '../models/UserPreference': makeModel(admins),
  '../models/SensorData': { ...makeModel(uplinks, { size: 5 * 1024 * 1024 }), ...charts() },
};
const orig = Module._load;
Module._load = function (req, ...rest) { return models[req] || orig.call(this, req, ...rest); };

const res = () => {
  const r = { code: 200, headers: {}, chunks: [], ended: false, destroyed: false, handlers: {} };
  r.status = (n) => { r.code = n; return r; };
  r.json = (b) => { r.body = b; return r; };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.removeHeader = (k) => { delete r.headers[k]; };
  r.write = (c) => { r.headersSent = true; r.chunks.push(c); return true; };
  r.end = () => { r.ended = true; r.writableEnded = true; };
  r.on = (ev, fn) => { r.handlers[ev] = fn; };
  r.once = r.on; r.off = () => {};
  r.destroy = (e) => { r.destroyed = true; r.destroyError = e; };
  return r;
};

(async () => {
  const c = require(src('controllers', 'backup.controller.js'));

  // ── summary
  let r = res(); await c.getSummary({}, r);
  const s = r.body;
  assert.deepStrictEqual(s.items.map((i) => [i.key, i.count]), [['gateways', 2], ['devices', 1], ['admin', 1], ['receivedData', 2]]);
  assert.strictEqual(s.items[3].sizeBytes, 5 * 1024 * 1024);
  assert.strictEqual(s.items[1].sizeBytes, null, 'a size PostgreSQL cannot tell is null, not a guess');
  assert.strictEqual(s.items[0].latest, '2026-11-02T00:00:00.000Z');
  assert.strictEqual(s.receivedPerDay.length, 14, 'one entry per day, zero-filled');
  assert.strictEqual(s.receivedPerDay[13].day, new Date(today).toISOString().slice(0, 10));
  assert.strictEqual(s.receivedPerDay[13].count, 3); assert.strictEqual(s.receivedPerDay[12].count, 7); assert.strictEqual(s.receivedPerDay[0].count, 0);
  assert.deepStrictEqual(s.receivedPerGateway, [{ label: 'Gate A', value: 10 }, { label: 'ffeeddccbbaa9988', value: 1 }], 'names for known gateways, ids written differently are one gateway, unknown ones by EUI');
  assert.deepStrictEqual(s.receivedPerDevice, [{ label: 'node1', value: 10 }, { label: '8899aabbccddeeff', value: 2 }]);
  assert.ok(!JSON.stringify(s).includes('passwordHash'));

  // an empty database
  const saved = uplinks.splice(0); const savedCharts = charts();
  Object.assign(models['../models/SensorData'], charts(true));
  r = res(); await c.getSummary({}, r);
  assert.strictEqual(r.body.items[3].count, 0); assert.strictEqual(r.body.items[3].sizeBytes, 0); assert.strictEqual(r.body.items[3].latest, null);
  assert.deepStrictEqual(r.body.receivedPerGateway, []);
  assert.strictEqual(r.body.receivedPerDay.reduce((a, d) => a + d.count, 0), 0);
  uplinks.push(...saved); Object.assign(models['../models/SensorData'], savedCharts);

  // a database error goes to the error handler
  let failed = null;
  models['../models/Gateway'].estimatedCount = async () => { throw new Error('db down'); };
  await c.getSummary({}, res(), (e) => { failed = e; });
  assert.strictEqual(failed.message, 'db down');
  models['../models/Gateway'].estimatedCount = async () => gateways.length;

  // ── include parameter
  assert.deepStrictEqual(c.parseInclude(undefined).map((i) => i.key), ['gateways', 'devices', 'admin', 'receivedData']);
  assert.deepStrictEqual(c.parseInclude('devices, gateways,devices').map((i) => i.key), ['devices', 'gateways']);
  for (const bad of ['', ',', 'credentials', 'gateways,passwords', 'passwordResets', '../x', 'Gateways']) assert.strictEqual(c.parseInclude(bad), null, `${bad} is refused`);
  assert.ok(!c.ITEMS.some((i) => /credential|reset/i.test(i.key)), 'passwords are not a backup item');

  // ── download: everything
  r = res(); await c.downloadBackup({ query: {} }, r);
  assert.ok(r.ended);
  assert.match(r.headers['Content-Disposition'], /^attachment; filename="sensors-backup-\d{8}-\d{6}\.json"$/);
  assert.match(r.headers['Content-Type'], /application\/json/);
  const file = JSON.parse(r.chunks.join(''));
  assert.strictEqual(file.app, 'sensors'); assert.strictEqual(file.format, 1);
  assert.deepStrictEqual(file.counts, { gateways: 2, devices: 1, admin: 1, receivedData: 2 });
  assert.strictEqual(file.data.gateways[1].gatewayName, 'Gate B'); assert.strictEqual(file.data.receivedData.length, 2);
  assert.ok(!r.chunks.join('').includes('passwordHash'));

  // only what was chosen, in the order given
  r = res(); await c.downloadBackup({ query: { include: 'admin,gateways' } }, r);
  const part = JSON.parse(r.chunks.join(''));
  assert.deepStrictEqual(Object.keys(part.data), ['admin', 'gateways']); assert.deepStrictEqual(part.counts, { admin: 1, gateways: 2 });

  // an empty collection is an empty list
  models['../models/Node'].iterate = () => rowsOf([]);
  r = res(); await c.downloadBackup({ query: { include: 'devices' } }, r);
  assert.deepStrictEqual(JSON.parse(r.chunks.join('')).data, { devices: [] });

  // bad input: 400 and no file
  r = res(); await c.downloadBackup({ query: { include: 'credentials' } }, r);
  assert.strictEqual(r.code, 400); assert.ok(r.body.error); assert.strictEqual(r.chunks.length, 0);
  r = res(); await c.downloadBackup({ query: { include: '' } }, r); assert.strictEqual(r.code, 400);

  // the database fails before anything was sent: a JSON error, not a file
  models['../models/Gateway'].iterate = () => ({ [Symbol.asyncIterator]() { throw new Error('cursor failed'); } });
  failed = null; r = res(); r.write = (c2) => { r.chunks.push(c2); return true; };   // headers are not sent yet by a write in this fake
  await c.downloadBackup({ query: { include: 'gateways' } }, r, (e) => { failed = e; });
  assert.ok(r.destroyed || failed, 'a failure is never ended as if the file were complete');
  assert.ok(!r.ended);

  // ── CSV (the fake gateway / device models work again)
  for (const [k, docs] of [['../models/Gateway', gateways], ['../models/Node', devices]]) models[k].iterate = () => rowsOf(docs);
  const zlib = require('zlib');
  const { csvCell } = require(src('services', 'backupCsv.js'));
  const { crc32 } = require(src('services', 'zipStream.js'));
  const asText = (rr) => Buffer.concat(rr.chunks.map((x) => Buffer.from(x))).toString('utf8');
  assert.strictEqual(csvCell('a,b'), '"a,b"'); assert.strictEqual(csvCell('say "hi"'), '"say ""hi"""'); assert.strictEqual(csvCell('l1\nl2'), '"l1\nl2"');
  assert.strictEqual(csvCell(null), ''); assert.strictEqual(csvCell(-90), '-90'); assert.strictEqual(csvCell(false), 'false'); assert.strictEqual(csvCell(new Date('2026-12-01T00:00:00Z')), '2026-12-01T00:00:00.000Z');
  assert.strictEqual(csvCell('=SUM(A1)'), "'=SUM(A1)", 'text a spreadsheet would run as a formula is neutralised');
  assert.strictEqual(csvCell('+Q==', { safe: true }), '+Q==', 'a safe column is kept exactly');
  assert.strictEqual(csvCell({ a: 1 }), '"{""a"":1}"');

  // one item: one .csv
  uplinks[0].data = '+AB='; uplinks[0].decodedPayload = { kind: 'dataset', samples: [1, 2] }; uplinks[0].deviceName = '=cmd';
  r = res(); await c.downloadBackup({ query: { include: 'receivedData', format: 'csv' } }, r);
  assert.ok(r.ended);
  assert.match(r.headers['Content-Disposition'], /^attachment; filename="sensors-receivedData-\d{8}-\d{6}\.csv"$/);
  assert.match(r.headers['Content-Type'], /^text\/csv/);
  const csv = asText(r);
  assert.ok(csv.startsWith('\uFEFF_id,deviceName,devEui,timestamp,rssi,snr,fPort,data,gatewayId'), 'BOM + header');
  const lines = csv.split('\r\n'); assert.strictEqual(lines.length, 4, 'header + 2 rows + the final line break');
  assert.ok(lines[1].includes("'=cmd") && lines[1].includes(',+AB=,') && lines[1].includes('"{""kind"":""dataset"",""samples"":[1,2]}"'));
  const admin = (await (async () => { const rr = res(); await c.downloadBackup({ query: { include: 'admin', format: 'csv' } }, rr); return asText(rr); })());
  assert.ok(admin.includes('hasPhoto') && !admin.includes('photo,') && admin.includes('midnight-dark'));

  // several items: a .zip with one .csv per item
  r = res(); await c.downloadBackup({ query: { include: 'gateways,devices,receivedData', format: 'csv' } }, r);
  assert.ok(r.ended);
  assert.match(r.headers['Content-Disposition'], /^attachment; filename="sensors-backup-\d{8}-\d{6}\.zip"$/);
  assert.strictEqual(r.headers['Content-Type'], 'application/zip');
  const zip = Buffer.concat(r.chunks.map((x) => Buffer.from(x)));
  fs.writeFileSync(process.env.ZIP_OUT || path.join(require('os').tmpdir(), 'backup-test.zip'), zip);
  const end = zip.length - 22;
  assert.strictEqual(zip.readUInt32LE(end), 0x06054b50); const count = zip.readUInt16LE(end + 10); let at = zip.readUInt32LE(end + 16);
  assert.strictEqual(count, 3);
  const found = {};
  for (let i = 0; i < count; i++) {
    assert.strictEqual(zip.readUInt32LE(at), 0x02014b50);
    const crc = zip.readUInt32LE(at + 16), csize = zip.readUInt32LE(at + 20), usize = zip.readUInt32LE(at + 24), n = zip.readUInt16LE(at + 28), local = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + n);
    const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const raw = zlib.inflateRawSync(zip.subarray(dataAt, dataAt + csize));
    assert.strictEqual(raw.length, usize, `${name}: size`); assert.strictEqual(crc32(raw), crc, `${name}: crc`);
    assert.strictEqual(zip.readUInt32LE(dataAt + csize), 0x08074b50, `${name}: data descriptor`);
    found[name] = raw.toString('utf8'); at += 46 + n;
  }
  assert.deepStrictEqual(Object.keys(found), ['gateways.csv', 'devices.csv', 'receivedData.csv']);
  assert.ok(found['gateways.csv'].includes('Gate B') && found['receivedData.csv'].includes('node1'));

  // a big table (many pieces, so the compressor is flushed again and again) comes back byte for byte
  const many = Array.from({ length: 6000 }, (_, i) => ({ _id: 'x' + i, deviceName: 'node' + (i % 7), devEui: '0011223344556677', timestamp: new Date(today), rssi: -80 - (i % 30), data: 'AAEC' + i }));
  uplinks.splice(0, uplinks.length, ...many);
  r = res(); await c.downloadBackup({ query: { include: 'devices,receivedData', format: 'csv' } }, r);
  const big = Buffer.concat(r.chunks.map((x) => Buffer.from(x))); const e2 = big.length - 22; let a2 = big.readUInt32LE(e2 + 16);
  a2 += 46 + big.readUInt16LE(a2 + 28);   // skip devices.csv
  const lo = big.readUInt32LE(a2 + 42), cs = big.readUInt32LE(a2 + 20), d0 = lo + 30 + big.readUInt16LE(lo + 26);
  const back = zlib.inflateRawSync(big.subarray(d0, d0 + cs)).toString('utf8');
  assert.strictEqual(back.split('\r\n').length, 6002, 'header + 6000 rows + final break'); assert.ok(back.includes('x5999,node'));

  // bad format: 400 and no file
  for (const bad of ['xml', '', 'JSON', ['csv', 'json']]) { r = res(); await c.downloadBackup({ query: { include: 'gateways', format: bad } }, r); assert.strictEqual(r.code, 400, `${JSON.stringify(bad)} is refused`); assert.strictEqual(r.chunks.length, 0); }
  assert.strictEqual(c.parseFormat(undefined), 'json'); assert.strictEqual(c.parseFormat('csv'), 'csv');

  console.log('backup: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
