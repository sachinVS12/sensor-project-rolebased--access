// Checks the ID rules of the API with stubs (no database or ChirpStack needed): node run: node test/ids.test.js
const Module = require('module'); const assert = require('assert');

const GW_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const NODE_ID = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const state = { nodes: [], cs: true, csApps: new Set(['11111111-1111-1111-1111-111111111111']), csProfiles: new Set(['22222222-2222-2222-2222-222222222222']), created: [], unlinked: [], followed: [] };
const copy = (n) => (n ? { ...n } : null);   // a separate copy: an update below must not change what was read before
const stubs = {
  '../models/Node': {
    findByEuiOrName: async (eui, name, excludeId = null) => copy(state.nodes.find((n) => (n.devEui === eui || n.deviceName === name) && (!excludeId || String(n._id) !== String(excludeId)))),
    findById: async (id) => copy(state.nodes.find((x) => String(x._id) === String(id))),
    list: async () => state.nodes.map(copy),
    create: async (fields) => { const n = { ...fields, _id: NODE_ID }; state.nodes.push(n); return copy(n); },
    update: async (id, u) => { const n = state.nodes.find((x) => String(x._id) === String(id)); if (!n) return null; Object.assign(n, u); return copy(n); },
    clearGateway: async (id) => { state.unlinked.push(id); return 2; },
  },
  '../models/Gateway': {
    findById: async (id) => (String(id) === GW_ID ? { _id: id, gatewayName: 'gw-1' } : null),
    list: async () => [{ _id: GW_ID, gatewayName: 'gw-1' }],
    remove: async () => ({ _id: GW_ID, gatewayEui: 'aabbccddeeff0011' }),
  },
  '../models/FeedData': { deleteByDevEui: async () => 0 },
  '../services/deviceRefs': { followDeviceEdit: async (a) => { state.followed.push(a); return { feedData: 1, downlinks: 1, sensorData: 1 }; } },
  '../services/deviceRegistry': { deviceNames: {} },
  '../services/mqtt.service': { buildTopic: (a, e) => `application/${a}/device/${e}/event/up`, subscribeTopic() {}, unsubscribeTopic: async () => {} },
  '../services/chirpstack.service': {
    isEnabled: () => state.cs,
    defaultDeviceProfileId: () => '22222222-2222-2222-2222-222222222222',
    findApplication: async (id) => (state.csApps.has(id) ? { id } : null),
    findDeviceProfile: async (id) => (state.csProfiles.has(id) ? { id } : null),
    createDevice: async (a) => { state.created.push(a); return { created: true }; },
    updateDevice: async () => ({ updated: true }),
    replaceDevice: async () => ({ updated: true }),
    deleteDevice: async () => {},
    deleteGateway: async () => {},
  },
};
const orig = Module._load;
Module._load = function (req, ...rest) { return stubs[req] || orig.call(this, req, ...rest); };
const nodes = require('../src/controllers/node.controller.js');
const gateways = require('../src/controllers/gateway.controller.js');
const { validateEntityId, validateUuid } = require('../src/utils/ids.js');
const res = () => { const r = { code: 200 }; r.status = (n) => { r.code = n; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };
const body = (o) => ({ deviceName: 'dev1', devEui: '0011223344556677', applicationId: '11111111-1111-1111-1111-111111111111', ...o });

(async () => {
  // ID format middleware
  let nexted = false; let r = res(); validateEntityId({}, r, () => { nexted = true; }, 'xyz'); assert.strictEqual(r.code, 400); assert.ok(!nexted);
  validateEntityId({}, res(), () => { nexted = true; }, GW_ID); assert.ok(nexted);
  r = res(); validateUuid({}, r, () => {}, 'not-a-uuid'); assert.strictEqual(r.code, 400);
  nexted = false; validateUuid({}, res(), () => { nexted = true; }, '11111111-1111-1111-1111-111111111111'); assert.ok(nexted);

  // create: gateway by ID, profile defaulted and stored
  r = res(); await nodes.createNode({ body: body({ gatewayId: GW_ID }) }, r);
  assert.strictEqual(r.code, 201, JSON.stringify(r.body));
  assert.strictEqual(r.body.node.gatewayId, GW_ID); assert.strictEqual(r.body.node.gatewayName, 'gw-1');
  assert.strictEqual(r.body.node.deviceProfileId, '22222222-2222-2222-2222-222222222222');
  assert.strictEqual(state.created[0].deviceProfileId, '22222222-2222-2222-2222-222222222222');

  // create: unknown / malformed references are 400
  r = res(); await nodes.createNode({ body: body({ deviceName: 'd2', devEui: '0011223344556688', gatewayId: 'ffffffff-ffff-ffff-ffff-ffffffffffff' }) }, r); assert.strictEqual(r.code, 400); assert.match(r.body.error, /Gateway not found/);
  r = res(); await nodes.createNode({ body: body({ deviceName: 'd2', devEui: '0011223344556688', gatewayId: 'nope' }) }, r); assert.strictEqual(r.code, 400); assert.match(r.body.error, /Invalid gateway id/);
  r = res(); await nodes.createNode({ body: body({ deviceName: 'd2', devEui: '0011223344556688', applicationId: '99999999-9999-9999-9999-999999999999' }) }, r); assert.strictEqual(r.code, 400); assert.match(r.body.error, /Application not found/);
  r = res(); await nodes.createNode({ body: body({ deviceName: 'd2', devEui: '0011223344556688', applicationId: 'my-app' }) }, r); assert.strictEqual(r.code, 400); assert.match(r.body.error, /Application ID must be a ChirpStack/);
  r = res(); await nodes.createNode({ body: body({ deviceName: 'd2', devEui: '0011223344556688', deviceProfileId: '88888888-8888-8888-8888-888888888888' }) }, r); assert.strictEqual(r.code, 400); assert.match(r.body.error, /Device profile not found/);
  r = res(); await nodes.createNode({ body: body() }, r); assert.strictEqual(r.code, 409);
  // Join EUI: optional, 16 hex characters, stored lower case
  for (const bad of ['xyz', '0011', 123]) {
    r = res(); await nodes.createNode({ body: body({ deviceName: 'd2', devEui: '0011223344556688', joinEui: bad }) }, r);
    assert.strictEqual(r.code, 400); assert.match(r.body.error, /Join EUI must be 16 hex/);
  }
  assert.strictEqual(state.nodes.length, 1, 'nothing saved for the rejected requests');

  // list shows the gateway name; edit without a profile keeps the stored one; unlinking the gateway
  r = res(); await nodes.getNodes({}, r); assert.strictEqual(r.body[0].gatewayName, 'gw-1');
  r = res(); await nodes.updateNode({ params: { id: NODE_ID }, body: body({ gatewayId: '' }) }, r);
  assert.strictEqual(r.code, 200, JSON.stringify(r.body)); assert.strictEqual(r.body.node.gatewayId, ''); assert.strictEqual(r.body.node.deviceProfileId, '22222222-2222-2222-2222-222222222222');
  r = res(); await nodes.getNode({ params: { id: 'dddddddd-dddd-dddd-dddd-dddddddddddd' } }, r); assert.strictEqual(r.code, 404);

  r = res(); await nodes.updateNode({ params: { id: NODE_ID }, body: body({ gatewayId: '', joinEui: ' AABBCCDDEEFF0011 ' }) }, r);
  assert.strictEqual(r.code, 200, JSON.stringify(r.body)); assert.strictEqual(r.body.node.joinEui, 'aabbccddeeff0011');
  r = res(); await nodes.updateNode({ params: { id: NODE_ID }, body: body({ gatewayId: '' }) }, r);
  assert.strictEqual(r.body.node.joinEui, '', 'no Join EUI sent = none');

  // changing the DevEUI: feed data, downlinks and uplinks follow the device to the new DevEUI
  state.followed.length = 0;
  r = res(); await nodes.updateNode({ params: { id: NODE_ID }, body: body({ devEui: '00112233445566AA', gatewayId: '' }) }, r);
  assert.strictEqual(r.code, 200, JSON.stringify(r.body));
  assert.deepStrictEqual(state.followed, [{ oldEui: '0011223344556677', newEui: '00112233445566aa', deviceName: 'dev1' }]);
  r = res(); await nodes.updateNode({ params: { id: NODE_ID }, body: body({ devEui: '0011223344556677', gatewayId: '' }) }, r);
  assert.strictEqual(r.code, 200); assert.strictEqual(state.followed[1].oldEui, '00112233445566aa');   // and back again

  // sync off: any application text is accepted (no ChirpStack to ask)
  state.cs = false;
  r = res(); await nodes.createNode({ body: body({ deviceName: 'd3', devEui: '0011223344556699', applicationId: 'my-app' }) }, r); assert.strictEqual(r.code, 201);
  state.cs = true;

  // deleting a gateway unlinks its devices
  r = res(); await gateways.deleteGateway({ params: { id: GW_ID } }, r);
  assert.strictEqual(r.code, 200); assert.strictEqual(r.body.nodesUnlinked, 2); assert.deepStrictEqual(state.unlinked, [GW_ID]);
  console.log('ID rules: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
