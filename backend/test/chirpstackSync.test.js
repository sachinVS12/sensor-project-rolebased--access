// Every create / edit / delete of the dashboard must end up in ChirpStack, and a ChirpStack failure must not leave the two apart.
// Real chirpstack.service + controllers, in-memory models, a fake ChirpStack REST API. Run: node test/chirpstackSync.test.js
const Module = require('module');
const path = require('path');
const assert = require('assert');
const src = (...p) => path.join(__dirname, '..', 'src', ...p);

const TENANT = 'aaaaaaaa-0000-4000-8000-000000000001';
const OTHER_TENANT = 'aaaaaaaa-0000-4000-8000-000000000002';
const APP = 'bbbbbbbb-0000-4000-8000-000000000001';
const APP2 = 'bbbbbbbb-0000-4000-8000-000000000002';
const DP = 'cccccccc-0000-4000-8000-000000000001';
const env = { CHIRPSTACK_API_URL: 'http://cs.test:8090', CHIRPSTACK_API_TOKEN: 'tok-0000000000', CHIRPSTACK_TENANT_ID: TENANT, CHIRPSTACK_DEVICE_PROFILE_ID: '', AUTH_SECRET: 'x'.repeat(32) };

// ── fake ChirpStack
const cs = { gateways: new Map(), devices: new Map(), keys: new Map(), queue: new Map(), apps: new Map([[APP, { id: APP, name: 'a1', tenantId: TENANT }], [APP2, { id: APP2, name: 'a2', tenantId: TENANT }]]) };
const fail = { deleteGateway: false, deleteDevice: false };
const calls = [];
global.fetch = async (url, opts = {}) => {
  const u = new URL(url); const method = opts.method || 'GET'; const body = opts.body ? JSON.parse(opts.body) : null; const p = u.pathname;
  calls.push(`${method} ${p}`);
  const send = (b, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(b) });
  const exists = () => send({ code: 6, message: 'object already exists' }, 409);
  const missing = () => send({ code: 5, message: 'object does not exist' }, 404);
  let m;
  if (p === '/api/gateways' && method === 'POST') {
    const g = body.gateway; if (cs.gateways.has(g.gateway_id)) return exists();
    cs.gateways.set(g.gateway_id, { gatewayId: g.gateway_id, name: g.name, tenantId: g.tenant_id, tags: g.tags, description: g.description, location: g.location, statsInterval: g.stats_interval }); return send({});
  }
  if ((m = /^\/api\/gateways\/([0-9a-f]+)$/.exec(p))) {
    const g = cs.gateways.get(m[1]);
    if (method === 'GET') return g ? send({ gateway: g }) : missing();
    if (method === 'PUT') { if (!g) return missing(); cs.gateways.set(m[1], { ...body.gateway }); return send({}); }
    if (method === 'DELETE') { if (fail.deleteGateway) return send({ code: 13, message: 'database down' }, 500); if (!g) return missing(); cs.gateways.delete(m[1]); return send({}); }
  }
  if (p === '/api/devices' && method === 'POST') {
    const d = body.device; if (cs.devices.has(d.dev_eui)) return exists();
    cs.devices.set(d.dev_eui, { devEui: d.dev_eui, name: d.name, applicationId: d.application_id, deviceProfileId: d.device_profile_id, joinEui: d.join_eui || '', isDisabled: !!d.is_disabled }); return send({});
  }
  if ((m = /^\/api\/devices\/([0-9a-f]+)(\/keys|\/queue)?$/.exec(p))) {
    const eui = m[1]; const d = cs.devices.get(eui);
    if (!m[2]) {
      if (method === 'GET') return d ? send({ device: d }) : missing();
      if (method === 'PUT') { if (!d) return missing(); cs.devices.set(eui, { ...body.device }); return send({}); }
      if (method === 'DELETE') { if (fail.deleteDevice) return send({ code: 13, message: 'database down' }, 500); if (!d) return missing(); cs.devices.delete(eui); return send({}); }
    }
    if (!d) return missing();
    if (m[2] === '/keys') {
      if (method === 'GET') return cs.keys.has(eui) ? send({ deviceKeys: { nwkKey: cs.keys.get(eui), appKey: '0'.repeat(32) } }) : missing();
      cs.keys.set(eui, body.device_keys.nwk_key); return send({});
    }
    if (m[2] === '/queue') {
      const q = cs.queue.get(eui) || [];
      if (method === 'GET') return send({ totalCount: q.length, result: q });
      if (method === 'DELETE') { cs.queue.set(eui, []); return send({}); }
      if (method === 'POST') { q.push({ ...body.queueItem, isPending: false }); cs.queue.set(eui, q); return send({ id: 'q' + q.length }); }
    }
  }
  if ((m = /^\/api\/applications\/(.+)$/.exec(p)) && method === 'GET') return cs.apps.has(m[1]) ? send({ application: cs.apps.get(m[1]) }) : missing();
  if ((m = /^\/api\/device-profiles\/(.+)$/.exec(p)) && method === 'GET') return m[1] === DP ? send({ deviceProfile: { id: DP, name: 'p' } }) : missing();
  return send({ result: [] });
};

// ── in-memory models
let seq = 0; const id = () => `dddddddd-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
const table = () => {
  const rows = new Map();
  return {
    rows,
    findById: async (i) => rows.get(i) || null,
    create: async (f) => { const r = { _id: id(), ...f }; rows.set(r._id, r); return r; },
    update: async (i, f) => { const r = rows.get(i); if (!r) return null; Object.assign(r, f); return r; },
    remove: async (i) => { const r = rows.get(i); rows.delete(i); return r || null; },
    list: async () => [...rows.values()],
  };
};
const Gateway = table();
Gateway.findByEuiOrName = async (eui, name, ex) => [...Gateway.rows.values()].find((g) => g._id !== ex && (g.gatewayEui === eui || g.gatewayName === name)) || null;
const Node = table();
Node.findByEuiOrName = async (eui, name, ex) => [...Node.rows.values()].find((n) => n._id !== ex && (n.devEui === eui || n.deviceName === name)) || null;
Node.clearGateway = async () => 0;
Node.findByDevEui = async (eui) => [...Node.rows.values()].find((n) => n.devEui === eui) || null;
const Downlink = table();
Downlink.listByMessage = async (mid) => [...Downlink.rows.values()].filter((d) => d.messageId === mid).sort((a, b) => a.chunkIndex - b.chunkIndex);

const doc = { v: null };
const stubs = {
  '../config/env': env,
  '../models/ChirpstackSettings': { findByKey: async () => doc.v, save: async (k, f) => (doc.v = { key: k, ...f }) },
  '../models/Gateway': Gateway,
  '../models/Node': Node,
  '../models/Downlink': Downlink,
  '../models/FeedData': { deleteByDevEui: async () => 0 },
  '../services/deviceRefs': { followDeviceEdit: async () => ({}) },
  '../services/deviceRegistry': { deviceNames: {} },
  '../services/mqtt.service': { buildTopic: (a, e) => `application/${a}/device/${e}/event/up`, subscribeTopic() {}, unsubscribeTopic: async () => {}, publish: async () => {} },
  '../services/nodeView': { nodeJson: (n) => n, nodesJson: async (n) => n, gatewayNames: async () => new Map() },
  '../services/websocket.service': { broadcastDownlinkUpdate() {} },
  './websocket.service': { broadcastDownlinkUpdate() {} },
};
const orig = Module._load;
Module._load = function (req, ...rest) { return stubs[req] || orig.call(this, req, ...rest); };

const mkRes = () => { const r = { code: 200, headers: {} }; r.set = (k, v) => { r.headers[k] = v; return r; }; r.status = (c) => { r.code = c; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };
const quiet = [console.log, console.error];
const call = async (fn, req) => { const r = mkRes(); console.log = console.error = () => {}; try { await fn({ params: {}, query: {}, body: {}, ...req }, r); } finally { [console.log, console.error] = quiet; } return r; };

(async () => {
  const gw = require(src('controllers', 'gateway.controller.js'));
  const node = require(src('controllers', 'node.controller.js'));
  const dl = require(src('controllers', 'downlink.controller.js'));
  const GW = { destinationIp: '10.0.0.1', port: 1700, mode: 'UDP' };

  // ── gateways
  let r = await call(gw.createGateway, { body: { ...GW, gatewayName: 'gw one', gatewayEui: 'AA00000000000001', regionId: 'EU868' } });
  assert.strictEqual(r.code, 201);
  assert.deepStrictEqual([cs.gateways.get('aa00000000000001').name, cs.gateways.get('aa00000000000001').tags.region_id], ['gw one', 'EU868']);

  // already in ChirpStack (same tenant): linked AND renamed there, so both show the same
  cs.gateways.set('aa00000000000002', { gatewayId: 'aa00000000000002', name: 'old name', tenantId: TENANT, tags: { keep: '1' } });
  r = await call(gw.createGateway, { body: { ...GW, gatewayName: 'gw two', gatewayEui: 'aa00000000000002', regionId: 'US915' } });
  assert.strictEqual(r.code, 201); assert.ok(r.body.chirpstack.alreadyExisted && r.body.chirpstack.updated);
  assert.deepStrictEqual(cs.gateways.get('aa00000000000002').name, 'gw two', 'the name of the form reached ChirpStack');
  assert.deepStrictEqual(cs.gateways.get('aa00000000000002').tags, { keep: '1', region_id: 'US915' });

  // already in ChirpStack in ANOTHER tenant: refused, nothing saved here
  cs.gateways.set('aa00000000000003', { gatewayId: 'aa00000000000003', name: 'theirs', tenantId: OTHER_TENANT });
  r = await call(gw.createGateway, { body: { ...GW, gatewayName: 'gw three', gatewayEui: 'aa00000000000003' } });
  assert.strictEqual(r.code, 409); assert.match(r.body.error, /another ChirpStack tenant/);
  assert.ok(![...Gateway.rows.values()].some((g) => g.gatewayEui === 'aa00000000000003')); assert.strictEqual(cs.gateways.get('aa00000000000003').name, 'theirs');

  // EUI change keeps the location and description that ChirpStack had
  const g1 = [...Gateway.rows.values()].find((g) => g.gatewayEui === 'aa00000000000001');
  Object.assign(cs.gateways.get('aa00000000000001'), { location: { latitude: 12.9, longitude: 77.6, altitude: 900 }, description: 'roof' });
  r = await call(gw.updateGateway, { params: { id: g1._id }, body: { ...GW, gatewayName: 'gw one', gatewayEui: 'aa000000000000f1', regionId: 'EU868' } });
  assert.strictEqual(r.code, 200); assert.ok(!cs.gateways.has('aa00000000000001'));
  assert.deepStrictEqual([cs.gateways.get('aa000000000000f1').location.latitude, cs.gateways.get('aa000000000000f1').description], [12.9, 'roof']);

  // delete: ChirpStack refuses -> kept in BOTH places; works -> gone in both; already gone there -> gone here
  fail.deleteGateway = true;
  r = await call(gw.deleteGateway, { params: { id: g1._id } });
  assert.strictEqual(r.code, 502); assert.match(r.body.error, /not deleted/); assert.ok(Gateway.rows.has(g1._id) && cs.gateways.has('aa000000000000f1'));
  fail.deleteGateway = false;
  r = await call(gw.deleteGateway, { params: { id: g1._id } });
  assert.strictEqual(r.code, 200); assert.ok(r.body.chirpstack.deleted); assert.ok(!Gateway.rows.has(g1._id) && !cs.gateways.has('aa000000000000f1'));
  const g2 = [...Gateway.rows.values()].find((g) => g.gatewayEui === 'aa00000000000002'); cs.gateways.delete('aa00000000000002');
  r = await call(gw.deleteGateway, { params: { id: g2._id } }); assert.strictEqual(r.code, 200); assert.ok(r.body.chirpstack.notFound); assert.ok(!Gateway.rows.has(g2._id));

  // ── devices
  const KEY = '0123456789abcdef0123456789abcdef';
  r = await call(node.createNode, { body: { deviceName: 'node 1', devEui: 'EE00000000000001', applicationId: APP, deviceProfileId: DP, appKey: KEY } });
  assert.strictEqual(r.code, 201); assert.strictEqual(cs.devices.get('ee00000000000001').name, 'node 1'); assert.strictEqual(cs.keys.get('ee00000000000001'), KEY);

  // already in ChirpStack in the same application: the form's name, profile and key are written there
  cs.devices.set('ee00000000000002', { devEui: 'ee00000000000002', name: 'stale', applicationId: APP, deviceProfileId: '' });
  r = await call(node.createNode, { body: { deviceName: 'node 2', devEui: 'ee00000000000002', applicationId: APP, deviceProfileId: DP, appKey: KEY } });
  assert.strictEqual(r.code, 201); assert.ok(r.body.chirpstack.alreadyExisted);
  assert.deepStrictEqual([cs.devices.get('ee00000000000002').name, cs.devices.get('ee00000000000002').deviceProfileId, cs.keys.get('ee00000000000002')], ['node 2', DP, KEY]);

  // already in ChirpStack in ANOTHER application: refused (the dashboard would point to the wrong application), nothing saved
  cs.devices.set('ee00000000000003', { devEui: 'ee00000000000003', name: 'elsewhere', applicationId: APP2 });
  r = await call(node.createNode, { body: { deviceName: 'node 3', devEui: 'ee00000000000003', applicationId: APP, deviceProfileId: DP } });
  assert.strictEqual(r.code, 409); assert.match(r.body.error, /another application/);
  assert.ok(!(await Node.findByDevEui('ee00000000000003'))); assert.strictEqual(cs.devices.get('ee00000000000003').name, 'elsewhere');

  // edit: rename reaches ChirpStack; a device missing there is created again
  const n1 = await Node.findByDevEui('ee00000000000001');
  r = await call(node.updateNode, { params: { id: n1._id }, body: { deviceName: 'node 1b', devEui: 'ee00000000000001', applicationId: APP, deviceProfileId: DP } });
  assert.strictEqual(r.code, 200); assert.strictEqual(cs.devices.get('ee00000000000001').name, 'node 1b'); assert.strictEqual(cs.keys.get('ee00000000000001'), KEY, 'no key typed = the key stays');
  cs.devices.delete('ee00000000000001');
  r = await call(node.updateNode, { params: { id: n1._id }, body: { deviceName: 'node 1c', devEui: 'ee00000000000001', applicationId: APP, deviceProfileId: DP } });
  assert.strictEqual(r.code, 200); assert.strictEqual(cs.devices.get('ee00000000000001').name, 'node 1c');

  // enable / disable switch: ChirpStack's is_disabled flag follows, the other values stay; a ChirpStack failure changes nothing here
  assert.strictEqual(cs.devices.get('ee00000000000001').isDisabled, false);
  r = await call(node.setNodeDisabled, { params: { id: n1._id }, body: { isDisabled: true } });
  assert.strictEqual(r.code, 200); assert.strictEqual(r.body.node.isDisabled, true);
  assert.strictEqual(cs.devices.get('ee00000000000001').isDisabled, true); assert.strictEqual(cs.devices.get('ee00000000000001').name, 'node 1c');
  assert.strictEqual((await Node.findByDevEui('ee00000000000001')).isDisabled, true);
  r = await call(node.updateNode, { params: { id: n1._id }, body: { deviceName: 'node 1c', devEui: 'ee00000000000001', applicationId: APP, deviceProfileId: DP } });
  assert.strictEqual(r.code, 200); assert.strictEqual(cs.devices.get('ee00000000000001').isDisabled, true, 'an edit without the switch keeps the state');
  r = await call(node.updateNode, { params: { id: n1._id }, body: { deviceName: 'node 1c', devEui: 'ee00000000000001', applicationId: APP, deviceProfileId: DP, isDisabled: false } });
  assert.strictEqual(r.code, 200); assert.strictEqual(cs.devices.get('ee00000000000001').isDisabled, false); assert.strictEqual((await Node.findByDevEui('ee00000000000001')).isDisabled, false);
  r = await call(node.createNode, { body: { deviceName: 'node off', devEui: 'ee00000000000009', applicationId: APP, deviceProfileId: DP, isDisabled: true } });
  assert.strictEqual(r.code, 201); assert.strictEqual(cs.devices.get('ee00000000000009').isDisabled, true); assert.strictEqual(r.body.node.isDisabled, true);
  const off = await Node.findByDevEui('ee00000000000009'); await call(node.deleteNode, { params: { id: off._id } });

  // delete: ChirpStack refuses -> kept in both; works -> gone in both
  fail.deleteDevice = true;
  r = await call(node.deleteNode, { params: { id: n1._id } });
  assert.strictEqual(r.code, 502); assert.ok(Node.rows.has(n1._id) && cs.devices.has('ee00000000000001'));
  fail.deleteDevice = false;
  r = await call(node.deleteNode, { params: { id: n1._id } });
  assert.strictEqual(r.code, 200); assert.ok(!Node.rows.has(n1._id) && !cs.devices.has('ee00000000000001'));

  // ── downlinks: deleting a queued message takes it out of ChirpStack's queue, the other messages stay queued in order
  const eui = 'ee00000000000002';
  const item = (data, fPort = 10) => ({ devEui: eui, confirmed: false, fPort, data, isPending: false });
  cs.queue.set(eui, [item('AAEC'), item('BBBB'), item('CCCC'), item('DDDD', 11)]);
  const mk = (messageId, chunkIndex, data, status = 'queued', fPort = 10) => Downlink.create({ devEui: eui, fPort, data, messageId, chunkIndex, status });
  const M1 = '11111111-0000-4000-8000-000000000001'; const M2 = '11111111-0000-4000-8000-000000000002';
  await mk(M1, 1, 'AAEC'); await mk(M2, 1, 'BBBB'); await mk(M2, 2, 'CCCC'); const single = await mk('', 1, 'DDDD', 'queued', 11);
  r = await call(dl.deleteMessage, { params: { messageId: M2 } });
  assert.strictEqual(r.code, 200); assert.strictEqual(r.body.removed, 2); assert.strictEqual(r.body.chirpstack.removedFromQueue, 2);
  assert.deepStrictEqual(cs.queue.get(eui).map((q) => q.data), ['AAEC', 'DDDD'], 'only that message left ChirpStack, the rest kept its order');
  r = await call(dl.deleteDownlink, { params: { id: single._id } });
  assert.strictEqual(r.code, 200); assert.deepStrictEqual(cs.queue.get(eui).map((q) => q.data), ['AAEC']);
  // an item waiting for its acknowledgement would be lost by emptying the queue: refused, nothing deleted anywhere
  cs.queue.set(eui, [{ ...item('ZZZZ'), isPending: true }, item('AAEC')]);
  const before = Downlink.rows.size;
  r = await call(dl.deleteMessage, { params: { messageId: M1 } });
  assert.strictEqual(r.code, 409); assert.strictEqual(Downlink.rows.size, before); assert.strictEqual(cs.queue.get(eui).length, 2);
  // already transmitted: nothing to do in ChirpStack, removed here
  cs.queue.set(eui, []);
  const sent = await mk('11111111-0000-4000-8000-000000000003', 1, 'EEEE', 'transmitted');
  calls.length = 0;
  r = await call(dl.deleteDownlink, { params: { id: sent._id } });
  assert.strictEqual(r.code, 200); assert.ok(!calls.some((c) => c.includes('/queue')), 'a transmitted downlink does not touch the ChirpStack queue');

  console.log('chirpstack sync: all checks passed');
})().catch((e) => { [console.log, console.error] = quiet; console.error(e); process.exit(1); });
