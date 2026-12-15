// The heavy uplink totals are shared for a few seconds: node test/aggregateCache.test.js
process.env.MQTT_HOST = 'mqtt://x'; process.env.DATABASE_URL = 'postgresql://x';
const Module = require('module'); const assert = require('assert');
let queries = 0;
const stubs = { '../config/db': { query: async (sql) => { queries++; return { rows: [{ gateway_id: 'aa', last_seen: new Date(), n: '3', hour: 'h' }] }; }, isTimescale: () => false } };
const orig = Module._load; Module._load = function (req, ...rest) { return stubs[req] || orig.call(this, req, ...rest); };
const SensorData = require('../src/models/SensorData.js');

(async () => {
  const since = new Date(Date.now() - 24 * 3600 * 1000);
  await Promise.all([SensorData.lastSeenPerGateway(), SensorData.lastSeenPerGateway(), SensorData.lastSeenPerGateway()]);
  assert.strictEqual(queries, 1, 'three open dashboards, one query');
  const a = await SensorData.countPerGateway(since); await SensorData.countPerGateway(new Date(since.getTime() + 1000));
  assert.strictEqual(queries, 2); assert.deepStrictEqual(a, [{ gatewayId: 'aa', count: 3 }]);
  const h = await SensorData.countPerHour(since); await SensorData.countPerHour(since);
  assert.strictEqual(queries, 3); assert.deepStrictEqual(h, [{ hour: 'h', count: 3 }]);
  console.log('aggregate cache: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
