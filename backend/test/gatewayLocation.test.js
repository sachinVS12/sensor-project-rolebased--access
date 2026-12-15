// Gateway locations (Location page) with stubs, no database or ChirpStack needed: node test/gatewayLocation.test.js
const Module = require('module'); const assert = require('assert');

const GW_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const state = { cs: false, csCalls: [], csFail: null, updates: [], lastSeen: [] };
const gw = { _id: GW_ID, gatewayName: 'gw-1', gatewayEui: 'AABBCCDDEEFF0011', mode: 'local', regionId: 'IN865' };
const stubs = {
  '../models/Gateway': {
    findById: async (id) => (String(id) === GW_ID ? gw : null),
    list: async () => [{ ...gw, latitude: 12.97, longitude: 77.59 }, { ...gw, _id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', gatewayName: 'gw-2', gatewayEui: '1122334455667788' }],
    update: async (id, u) => { state.updates.push(u); return { ...gw, ...u }; },
  },
  '../models/SensorData': { lastSeenPerGateway: async () => state.lastSeen },
  '../models/Node': {},
  '../config/env': { GATEWAY_ACTIVE_MINUTES: 15 },
  '../services/chirpstack.service': {
    isEnabled: () => state.cs,
    setGatewayLocation: async (a) => { if (state.csFail) throw state.csFail; state.csCalls.push(a); return { updated: true }; },
  },
};
const orig = Module._load;
Module._load = function (req, ...rest) { return stubs[req] || orig.call(this, req, ...rest); };
const c = require('../src/controllers/gateway.controller.js');
const res = () => { const r = { code: 200 }; r.status = (n) => { r.code = n; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };
const put = async (body, id = GW_ID) => { const r = res(); await c.setGatewayLocation({ params: { id }, body }, r); return r; };

(async () => {
  // valid location (numbers or numeric text), altitude optional
  let r = await put({ latitude: 12.9716, longitude: '77.5946' });
  assert.strictEqual(r.code, 200); assert.deepStrictEqual(state.updates.pop(), { latitude: 12.9716, longitude: 77.5946, altitude: null });
  r = await put({ latitude: -33.8, longitude: 151.2, altitude: 920 });
  assert.strictEqual(r.code, 200); assert.strictEqual(state.updates.pop().altitude, 920);

  // bad values never reach the database
  for (const bad of [{}, { latitude: 91, longitude: 0 }, { latitude: 0, longitude: -181 }, { latitude: 'x', longitude: 1 }, { latitude: '', longitude: 1 }, { latitude: true, longitude: 1 }, { latitude: null, longitude: 5 }, { latitude: 1, longitude: 1, altitude: 'high' }]) {
    r = await put(bad); assert.strictEqual(r.code, 400, JSON.stringify(bad));
  }
  assert.strictEqual(state.updates.length, 0);

  // unknown gateway
  r = await put({ latitude: 1, longitude: 1 }, 'cccccccc-cccc-cccc-cccc-cccccccccccc'); assert.strictEqual(r.code, 404);

  // remove: both null
  r = await put({ latitude: null, longitude: null }); assert.strictEqual(r.code, 200);
  assert.deepStrictEqual(state.updates.pop(), { latitude: null, longitude: null, altitude: null });

  // ChirpStack sync on: written there first (EUI lower-cased); a ChirpStack failure saves nothing here
  state.cs = true;
  r = await put({ latitude: 10, longitude: 20 });
  assert.strictEqual(r.code, 200); assert.deepStrictEqual(state.csCalls.pop(), { gatewayEui: 'aabbccddeeff0011', latitude: 10, longitude: 20, altitude: null });
  assert.strictEqual(r.body.chirpstack.updated, true); state.updates.length = 0;
  const err = new Error('boom'); state.csFail = err;
  const log = console.error; console.error = () => {}; r = await put({ latitude: 10, longitude: 20 }); console.error = log;
  assert.strictEqual(r.code, 502); assert.strictEqual(state.updates.length, 0);
  state.csFail = null; state.cs = false;

  // map list: location, status from the last uplink
  state.lastSeen = [{ gatewayId: 'aa:bb:cc:dd:ee:ff:00:11', lastSeen: new Date() }];
  r = res(); await c.getGatewayMap({}, r);
  assert.strictEqual(r.body.gateways.length, 2);
  const [g1, g2] = r.body.gateways;
  assert.strictEqual(g1.status, 'active'); assert.strictEqual(g1.latitude, 12.97); assert.ok(g1.lastSeen);
  assert.strictEqual(g2.status, 'offline'); assert.strictEqual(g2.latitude, null); assert.strictEqual(g2.lastSeen, null);
  state.lastSeen = [{ gatewayId: 'aabbccddeeff0011', lastSeen: new Date(Date.now() - 3600 * 1000) }];
  r = res(); await c.getGatewayMap({}, r); assert.strictEqual(r.body.gateways[0].status, 'offline');

  console.log('gateway location: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
