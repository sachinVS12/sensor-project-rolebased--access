// Enable / disable switch of a device: PATCH /api/nodes/:id/disabled. Run: node test/nodeDisabled.test.js
const Module = require('module'); const assert = require('assert');

let csOn = true; let csFail = null; const csCalls = [];
const node = { _id: 'n1', deviceName: 'mohan', devEui: '50C6C10D19C40CCE', applicationId: 'app-1', deviceProfileId: 'prof-1', mode: 'OTAA', mqttTopic: 't', gatewayId: null, isDisabled: false };
const stubs = {
  '../models/Node': {
    findById: async (id) => (id === 'n1' ? { ...node } : null),
    update: async (id, f) => (id === 'n1' ? Object.assign(node, f) && { ...node } : null),
  },
  '../models/Gateway': { list: async () => [] },
  '../models/FeedData': {},
  '../services/deviceRegistry': { deviceNames: {} },
  '../services/mqtt.service': { buildTopic: () => 't', subscribeTopic() {}, unsubscribeTopic() {} },
  '../services/deviceRefs': {},
  '../services/chirpstack.service': {
    isEnabled: () => csOn,
    updateDevice: async (a) => { csCalls.push(a); if (csFail) throw csFail; return { updated: true }; },
  },
};
const orig = Module._load;
Module._load = function (req, ...rest) { return Object.prototype.hasOwnProperty.call(stubs, req) ? stubs[req] : orig.call(this, req, ...rest); };
const c = require('../src/controllers/node.controller.js');
const res = () => { const r = { code: 200 }; r.status = (n) => { r.code = n; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };

(async () => {
  // not valid
  for (const body of [{}, { isDisabled: 'yes' }, { isDisabled: 1 }, undefined]) {
    const r = res(); await c.setNodeDisabled({ params: { id: 'n1' }, body }, r); assert.strictEqual(r.code, 400, JSON.stringify(body));
  }
  let r = res(); await c.setNodeDisabled({ params: { id: 'zz' }, body: { isDisabled: true } }, r); assert.strictEqual(r.code, 404);

  // ChirpStack on: ChirpStack gets is_disabled first, then the dashboard saves it
  r = res(); await c.setNodeDisabled({ params: { id: 'n1' }, body: { isDisabled: true } }, r);
  assert.strictEqual(r.code, 200); assert.strictEqual(r.body.node.isDisabled, true); assert.strictEqual(r.body.chirpstack.updated, true);
  assert.strictEqual(csCalls.length, 1); assert.strictEqual(csCalls[0].isDisabled, true); assert.strictEqual(csCalls[0].devEui, '50c6c10d19c40cce');
  assert.strictEqual(csCalls[0].joinEui, undefined, 'the join EUI of ChirpStack is not touched');

  // the string form of the browser is accepted too
  r = res(); await c.setNodeDisabled({ params: { id: 'n1' }, body: { isDisabled: 'false' } }, r);
  assert.strictEqual(r.code, 200); assert.strictEqual(r.body.node.isDisabled, false); assert.strictEqual(csCalls[1].isDisabled, false);

  // ChirpStack fails: nothing changes here
  csFail = Object.assign(new Error('boom'), { status: 500 });
  r = res(); await c.setNodeDisabled({ params: { id: 'n1' }, body: { isDisabled: true } }, r);
  assert.strictEqual(r.code, 502); assert.ok(/ChirpStack/.test(r.body.error)); assert.strictEqual(node.isDisabled, false, 'state kept when ChirpStack refuses');
  csFail = null;

  // ChirpStack sync off: only the dashboard changes
  csOn = false; csCalls.length = 0;
  r = res(); await c.setNodeDisabled({ params: { id: 'n1' }, body: { isDisabled: true } }, r);
  assert.strictEqual(r.code, 200); assert.strictEqual(r.body.node.isDisabled, true); assert.strictEqual(r.body.chirpstack.enabled, false); assert.strictEqual(csCalls.length, 0);

  console.log('node disabled switch: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
