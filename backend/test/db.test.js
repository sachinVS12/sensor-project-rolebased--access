// The PostgreSQL layer with a fake query function (no database needed): node test/db.test.js
// Checks the SQL the models build, the row -> API object conversion and the backup importer.
const Module = require('module'); const assert = require('assert'); const fs = require('fs'); const os = require('os'); const path = require('path');

const log = [];
let nextRows = [];
const fake = async (sql, params) => { log.push({ sql: sql.replace(/\s+/g, ' ').trim(), params }); const rows = nextRows; nextRows = []; return { rows, rowCount: rows.length }; };
const ts = { on: false };
const stubs = { '../config/db': { query: fake, withTransaction: async (fn) => fn({ query: fake }), isTimescale: () => ts.on } };
const orig = Module._load;
Module._load = function (req, ...rest) { return stubs[req] || orig.call(this, req, ...rest); };

const { toDoc, isUniqueViolation, defineTable } = require('../src/db/helpers.js');
const { STATEMENTS } = require('../src/db/schema.js');
const src = (...p) => path.join(__dirname, '..', 'src', ...p);

(async () => {
  // row -> API object: camelCase fields, id -> string _id
  assert.deepStrictEqual(toDoc({ id: 'u1', device_name: 'n', f_port: 2, created_at: 1 }), { _id: 'u1', deviceName: 'n', fPort: 2, createdAt: 1 });
  assert.strictEqual(toDoc(undefined), null);
  assert.ok(isUniqueViolation({ code: '23505' }) && !isUniqueViolation({ code: '11000' }) && !isUniqueViolation(null));

  // insert / update / upsert are parameterised and only accept known fields
  const t = defineTable('things', { columns: ['deviceName', 'payload', 'fPort'], json: ['payload'], timestamps: true });
  nextRows = [{ id: 'x', device_name: 'a' }];
  const row = await t.insert({ deviceName: 'a', payload: [1, 2], fPort: undefined });
  assert.strictEqual(log.pop().sql, 'INSERT INTO things ("device_name", "payload") VALUES ($1, $2::jsonb) RETURNING *');
  assert.deepStrictEqual(row, { _id: 'x', deviceName: 'a' });
  await t.insert({ deviceName: 'a', payload: [1, 2] }); assert.deepStrictEqual(log.pop().params, ['a', '[1,2]'], 'arrays are sent as JSON, not as a PostgreSQL array');
  await assert.rejects(t.insert({ evil: 1 }), /unknown field/);
  await assert.rejects(t.insert({ 'deviceName"; DROP TABLE x; --': 1 }), /unknown field/);
  await t.update('id1', { deviceName: 'b' });
  let q = log.pop(); assert.strictEqual(q.sql, 'UPDATE things SET "device_name" = $1, updated_at = now() WHERE id = $2::uuid RETURNING *'); assert.deepStrictEqual(q.params, ['b', 'id1']);
  await t.upsert('deviceName', { deviceName: 'a', fPort: 3 });
  assert.strictEqual(log.pop().sql, 'INSERT INTO things ("device_name", "f_port") VALUES ($1, $2) ON CONFLICT ("device_name") DO UPDATE SET "f_port" = EXCLUDED."f_port", updated_at = now() RETURNING *');
  await t.insertMany([{ deviceName: 'a', fPort: 1 }, { deviceName: 'b', fPort: 2 }], undefined, false);
  q = log.pop(); assert.strictEqual(q.sql, 'INSERT INTO things ("device_name", "f_port") VALUES ($1, $2), ($3, $4)'); assert.deepStrictEqual(q.params, ['a', 1, 'b', 2]);

  // paging through a table: keyset on id, a short page ends it
  const pages = [[{ id: 'a' }, { id: 'b' }], [{ id: 'c' }]]; const seen = [];
  const paged = defineTable('things', { columns: [] });
  for await (const d of paged.iterate(2, async (sql, params) => { log.push({ sql, params }); return { rows: pages.shift() || [] }; })) seen.push(d._id);
  assert.deepStrictEqual(seen, ['a', 'b', 'c']); assert.deepStrictEqual(log.pop().params, ['b', 2]);

  // models: the SQL that matters
  const Node = require(src('models', 'Node.js')); const Gateway = require(src('models', 'Gateway.js')); const Downlink = require(src('models', 'Downlink.js'));
  const SensorData = require(src('models', 'SensorData.js')); const FeedData = require(src('models', 'FeedData.js'));
  log.length = 0;
  await Node.findByEuiOrName('e', 'n', 'id9'); assert.match(log.pop().sql, /\(dev_eui = \$1 OR device_name = \$2\) AND \(\$3::uuid IS NULL OR id <> \$3::uuid\)/);
  await Gateway.findByEuiOrName('e', 'n'); assert.deepStrictEqual(log.pop().params, ['e', 'n', null]);
  await Node.topicInUse('t'); assert.deepStrictEqual(log.pop().params, ['t', null]);
  await Downlink.markOldestTransmitted('e', 7); assert.match(log.pop().sql, /status = 'queued' ORDER BY created_at, chunk_index LIMIT 1 FOR UPDATE SKIP LOCKED/);
  await Downlink.markOldestAcknowledged('e'); assert.match(log.pop().sql, /status = 'transmitted' AND confirmed ORDER BY created_at, chunk_index/);
  await SensorData.countPerHour(new Date()); assert.match(log.pop().sql, /AT TIME ZONE 'UTC'.*GROUP BY 1/);
  await assert.rejects(SensorData.create({ deviceName: 'n', devEui: 'e', timestamp: 'not a date' }), /Invalid uplink time/);
  nextRows = [{ id: 5 }]; const up = await SensorData.create({ deviceName: 'n', devEui: 'e', timestamp: '2026-12-09T05:34:00.123456789+00:00', decodedPayload: { a: 1 } });
  q = log.pop(); assert.strictEqual(up._id, '5'); assert.ok(q.params[2] instanceof Date); assert.strictEqual(q.params[q.params.length - 1], '{"a":1}');
  await FeedData.replaceForDevice('e', [{ devEui: 'e', deviceName: 'n', framePort: 1, purpose: 'p', sourceFile: '' }]);
  assert.deepStrictEqual(log.slice(-2).map((l) => l.sql.split(' ')[0]), ['DELETE', 'INSERT'], 'one transaction: delete the old upload, insert the new');

  // schema: every statement is idempotent and no MongoDB leftovers
  assert.ok(STATEMENTS.every((s) => /IF NOT EXISTS/.test(s)));
  assert.ok(!/mongo|ObjectId/i.test(STATEMENTS.join('\n')));

  // ── TimescaleDB
  const { ensureTimescale } = require(src('db', 'timescale.js'));
  const run = async (opts, answers, extFails = false) => {
    const sql = [];
    const q = async (text, params) => { const t = text.replace(/\s+/g, ' ').trim(); sql.push(t); const a = answers.find(([re]) => re.test(t)); return a ? a[1] : { rows: [], rowCount: 0 }; };
    const out = await ensureTimescale(opts, { query: q, withTransaction: async (fn) => fn({ query: q }), createExtension: async () => { if (extFails) throw new Error('extension "timescaledb" is not available'); } });
    return { out, sql };
  };
  const EXT = [/FROM pg_extension/, { rows: [{ extversion: '2.17.2' }], rowCount: 1 }];
  const PK_ID_ONLY = [/FROM pg_constraint c/, { rows: [{ conname: 'sensor_data_pkey', cols: ['id'] }], rowCount: 1 }];

  // available: the primary key gets the time column, then the table becomes a hypertable
  let r = await run({}, [EXT, PK_ID_ONLY]);
  assert.deepStrictEqual(r.out, { enabled: true, version: '2.17.2' });
  const iPk = r.sql.findIndex((x) => /ADD PRIMARY KEY \(id, "timestamp"\)/.test(x)); const iHyper = r.sql.findIndex((x) => /create_hypertable\('sensor_data', 'timestamp'/.test(x));
  assert.ok(r.sql.some((x) => /DROP CONSTRAINT "sensor_data_pkey"/.test(x)) && iPk > 0 && iHyper > iPk, 'primary key first, then create_hypertable');
  assert.ok(/migrate_data => true, if_not_exists => true/.test(r.sql[iHyper]), 'existing uplinks are moved into the chunks');
  assert.ok(!r.sql.some((x) => /add_compression_policy/.test(x)), 'no compression unless asked');

  // already a hypertable (a restart): nothing is converted again
  r = await run({}, [EXT, [/FROM timescaledb_information.hypertables/, { rows: [{}], rowCount: 1 }]]);
  assert.ok(!r.sql.some((x) => /create_hypertable|PRIMARY KEY/.test(x)));
  // the key already has the time column (a fresh install): only create_hypertable
  r = await run({}, [EXT, [/FROM pg_constraint c/, { rows: [{ conname: 'sensor_data_pkey', cols: ['id', 'timestamp'] }], rowCount: 1 }]]);
  assert.ok(!r.sql.some((x) => /DROP CONSTRAINT/.test(x)) && r.sql.some((x) => /create_hypertable/.test(x)));
  // compression on / off
  r = await run({ compressAfterDays: 7 }, [EXT]);
  assert.ok(r.sql.some((x) => /timescaledb.compress_segmentby = 'dev_eui'/.test(x)) && r.sql.some((x) => /add_compression_policy/.test(x)));
  r = await run({ compressAfterDays: 0 }, [EXT, [/proc_name/, { rows: [{}], rowCount: 1 }]]);
  assert.ok(r.sql.some((x) => /remove_compression_policy/.test(x)), 'switching compression off removes the policy');

  // not available: auto = plain table + warning, true = refuse, false = never asked
  const warn = console.warn; console.warn = () => {};
  r = await run({ mode: 'auto' }, [], true); assert.strictEqual(r.out.enabled, false); assert.ok(!r.sql.some((x) => /create_hypertable/.test(x)));
  console.warn = warn;
  await assert.rejects(run({ mode: 'true' }, [], true), /TimescaleDB is required/);
  r = await run({ mode: 'false' }, [EXT]); assert.strictEqual(r.out.enabled, false); assert.strictEqual(r.sql.length, 0);

  // hypertable-aware size / count / retention in the model
  ts.on = true; log.length = 0;
  nextRows = [{ n: 250000 }]; assert.strictEqual(await SensorData.estimatedCount(), 250000); assert.match(log.pop().sql, /approximate_row_count\('sensor_data'\)/);
  nextRows = [{ n: 123456 }]; await SensorData.dataSize(); assert.match(log.pop().sql, /hypertable_size\('sensor_data'\)/, 'the parent table alone would report almost nothing');
  await SensorData.applyRetentionPolicy(30);
  assert.match(log[0].sql, /remove_retention_policy\('sensor_data', if_exists => true\)/); assert.match(log[1].sql, /add_retention_policy/); assert.strictEqual(log[1].params[0], 30 * 86400);
  log.length = 0; await SensorData.applyRetentionPolicy(0); assert.strictEqual(log.length, 1, 'days = 0 only removes the policy');
  const { ensureSensorDataRetention, stopRetention } = require(src('services', 'retention.js'));
  log.length = 0; const lg = console.log; console.log = () => {}; await ensureSensorDataRetention(60); console.log = lg; stopRetention();
  assert.ok(log.some((l) => /add_retention_policy/.test(l.sql)), 'with TimescaleDB retention is a policy, not a timer');
  ts.on = false;
  assert.ok(/PRIMARY KEY \(id, "timestamp"\)/.test(STATEMENTS.find((x) => /CREATE TABLE IF NOT EXISTS sensor_data/.test(x))), 'a new table is hypertable-ready');

  // backup importer
  const { importBackup } = require(src('services', 'backupImport.js'));
  const file = path.join(os.tmpdir(), 'import-test.json');
  const G = 'a'.repeat(24);
  fs.writeFileSync(file, JSON.stringify({ app: 'sensors', format: 1, data: {
    gateways: [{ _id: G, gatewayName: 'gw "1"', gatewayEui: 'aa', destinationIp: '1.1.1.1', port: '1700', mode: 'local', createdAt: '2026-11-01T00:00:00.000Z' }],
    devices: [{ _id: 'b'.repeat(24), deviceName: 'd', devEui: 'bb', applicationId: 'app', mqttTopic: 't', gatewayId: G }, { _id: 'c'.repeat(24), deviceName: 'd2', devEui: 'cc', applicationId: 'app', mqttTopic: 't', gatewayId: 'unknown' }],
    admin: [{ _id: 'u', username: 'admin', theme: 'x' }],
    receivedData: [{ _id: 's1', deviceName: 'd', devEui: 'bb', timestamp: '2026-12-01T00:00:00.000Z', rssi: -90, decodedPayload: { k: '}' } }, { _id: 's2', deviceName: 'd', devEui: 'bb', timestamp: '2026-12-01T00:00:01.000Z' }],
  }, counts: {} }));
  const made = { nodes: [], batches: [] };
  const counts = await importBackup(file, {
    Gateway: { create: async (f) => ({ ...f, _id: 'new-gw' }) },
    Node: { create: async (f) => { made.nodes.push(f); return f; } },
    UserPreference: { save: async () => {} },
    SensorData: { insertMany: async (rows, q, returning) => { made.batches.push([rows, returning]); } },
  });
  assert.deepStrictEqual(counts, { gateways: 1, devices: 2, admin: 1, receivedData: 2 });
  assert.strictEqual(made.nodes[0].gatewayId, 'new-gw', 'a device follows its gateway to the new id'); assert.strictEqual(made.nodes[1].gatewayId, null);
  const [rows, returning] = made.batches[0]; assert.strictEqual(returning, false);
  assert.deepStrictEqual(Object.keys(rows[0]), Object.keys(rows[1]), 'every row has every column'); assert.ok(rows[0].timestamp instanceof Date);
  fs.writeFileSync(file, '{"data":{"gateways":[{"a":1'); await assert.rejects(importBackup(file, {}), /not a complete backup/);

  console.log('database layer: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
