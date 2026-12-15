// Regression tests for bugs found in the full review. Run: node test/regressions.test.js
const Module = require('module');
const path = require('path');
const assert = require('assert');

const src = (...p) => path.join(__dirname, '..', 'src', ...p);
const res = () => { const r = { code: 200 }; r.status = (n) => { r.code = n; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };

const calls = { hourlySince: [] };
const sqlLog = [];
const saved = [];
let lastLookup = null;
const GatewayModel = {
  findByEuiOrName: async (eui, name) => { lastLookup = [eui, name]; return null; },
  create: async (d) => { saved.push(d); return d; },
  list: async () => [],
};

const stubs = {
  '../config/env': { GATEWAY_ACTIVE_MINUTES: 15 },
  '../config/db': {   // only for the real SensorData model below: records the SQL instead of running it
    query: async (sql) => { sqlLog.push(sql); return { rows: [], rowCount: 0 }; },
    withTransaction: async (fn) => fn({ query: async () => ({ rows: [], rowCount: 0 }) }),
  },
  '../models/SensorData': {
    latestPerDevice: async () => [{ devEui: 'aa' }],
    lastSeenPerGateway: async () => [],
    countPerGateway: async () => [],
    countPerHour: async (since) => { calls.hourlySince.push(since); return []; },
  },
  '../models/Node': { count: async () => 0 },
  '../models/Downlink': { countByStatus: async () => ({ queued: 0, transmitted: 0, acknowledged: 0, failed: 0 }) },
  '../models/Gateway': GatewayModel,
  '../models/FeedData': {},
  '../services/deviceRefs': { followDeviceEdit: async () => ({}) },
  '../services/deviceRegistry': { deviceNames: {} },
  '../services/mqtt.service': { buildTopic: () => 't', subscribeTopic() {}, unsubscribeTopic: async () => {} },
  '../services/nodeView': { nodeJson: (n) => n, nodesJson: async (n) => n, gatewayNames: async () => new Map() },
  '../services/chirpstack.service': { isEnabled: () => false, defaultDeviceProfileId: () => '' },
};
const orig = Module._load;
Module._load = function (req, ...rest) { return stubs[req] || orig.call(this, req, ...rest); };

(async () => {
  // 1. a saved "partial" dataset is never the latest uplink and never counts as an uplink on the dashboard
  const { getLatest } = require(src('controllers', 'sensorData.controller.js'));
  const lr = res(); await getLatest({}, lr);
  assert.deepStrictEqual(lr.body, [{ devEui: 'aa' }], 'one row per device');

  const { getDashboard } = require(src('controllers', 'dashboard.controller.js'));
  const r = res(); await getDashboard({}, r);
  assert.strictEqual(r.code, 200);
  assert.strictEqual(calls.hourlySince.length, 1, 'the hourly count is one query');
  assert.strictEqual(r.body.uplinksPerHour.length, 24, 'the last 24 hours, zero-filled');

  // the SQL of the real model: partial datasets are skipped (and a row without a payload still counts)
  const RealSensorData = require(src('models', 'SensorData.js'));
  await RealSensorData.latestPerDevice();
  await RealSensorData.countPerHour(new Date());
  const [latestSql, hourlySql] = sqlLog;
  for (const sql of [latestSql, hourlySql]) assert.match(sql, /\(decoded_payload->>'kind'\) IS DISTINCT FROM 'partial'/);
  assert.match(latestSql, /DISTINCT ON \(dev_eui\)[\s\S]*ORDER BY dev_eui, "timestamp" DESC/, 'latest uplink per device in one query, newest first');
  console.log('ok  partial rows are not "latest" and not counted as uplinks');

  // 2. device fields that are not text are a 400, not a crash (.trim is not a function)
  const nodes = require(src('controllers', 'node.controller.js'));
  for (const fn of [nodes.createNode, nodes.updateNode]) {
    const rr = res();
    await fn({ params: { id: 'x' }, body: { deviceName: 123, devEui: '0011223344556677', applicationId: 'a' } }, rr);
    assert.strictEqual(rr.code, 400); assert.match(rr.body.error, /required/);
    const r2 = res();
    await fn({ params: { id: 'x' }, body: { deviceName: { a: 1 }, devEui: ['x'], applicationId: null } }, r2);
    assert.strictEqual(r2.code, 400);
  }
  console.log('ok  non-text device fields -> 400');

  // 3. gateway name is trimmed before the duplicate check and before saving
  const gw = require(src('controllers', 'gateway.controller.js'));
  const g = res();
  await gw.createGateway({ body: { gatewayName: '  gw-1  ', gatewayEui: 'AABBCCDDEEFF0011', destinationIp: '1.2.3.4', port: '1700', mode: 'local' } }, g);
  assert.strictEqual(g.code, 201);
  assert.strictEqual(saved[0].gatewayName, 'gw-1');
  assert.deepStrictEqual(lastLookup, ['aabbccddeeff0011', 'gw-1'], 'the duplicate check uses the trimmed name');
  const blank = res();
  await gw.createGateway({ body: { gatewayName: '   ', gatewayEui: 'AABBCCDDEEFF0011', destinationIp: '1.2.3.4', port: '1700', mode: 'local' } }, blank);
  assert.strictEqual(blank.code, 400);
  console.log('ok  gateway name trimmed; blank name rejected');

  console.log('regressions: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
