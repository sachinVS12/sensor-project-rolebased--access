// Network page: tenants (create / edit / delete) and the ChirpStack overview, against a fake ChirpStack. Run: node test/network.test.js
const Module = require('module');
const assert = require('assert');
const path = require('path');
const src = (...p) => path.join(__dirname, '..', 'src', ...p);

const T1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const T2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const env = { CHIRPSTACK_API_URL: 'http://cs.test:8090', CHIRPSTACK_API_TOKEN: 'env-token-0000', CHIRPSTACK_TENANT_ID: T1, CHIRPSTACK_DEVICE_PROFILE_ID: '', AUTH_SECRET: 'a-long-random-secret' };
let doc = null;
const model = { findByKey: async () => doc, save: async (key, fields) => { doc = { key, ...(doc || {}), ...fields, updatedAt: new Date() }; return doc; } };
const orig = Module._load;
Module._load = function (req, ...rest) {
  if (req === '../config/env') return env;
  if (req === '../models/ChirpstackSettings') return model;
  return orig.call(this, req, ...rest);
};

// ── a fake ChirpStack with two tenants
const tenants = new Map([
  [T1, { id: T1, name: 'Main', description: 'first', canHaveGateways: true, maxGatewayCount: 0, maxDeviceCount: 0, tags: { keep: 'me' }, createdAt: '2026-01-01T00:00:00Z' }],
  [T2, { id: T2, name: 'Second', description: '', canHaveGateways: false, maxGatewayCount: 5, maxDeviceCount: 50, createdAt: '2026-02-01T00:00:00Z' }],
]);
let n = 3;
const fail = { all: false, tenantsList: false, hang: false };
const calls = [];
global.fetch = async (url, opts = {}) => {
  const u = new URL(url); const method = opts.method || 'GET'; const body = opts.body ? JSON.parse(opts.body) : null;
  calls.push({ method, path: u.pathname + u.search, body });
  const send = (b, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(b) });
  if (fail.hang) await new Promise((_, rej) => opts.signal.addEventListener('abort', () => rej(opts.signal.reason)));   // never answers, gives up when the caller's timeout fires
  if (fail.all) throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
  const m = /^\/api\/tenants(?:\/([^/]+))?$/.exec(u.pathname);
  if (m) {
    if (fail.tenantsList && (!m[1] || method !== 'GET')) return send({ code: 16, message: '', details: [] }, 401);   // ChirpStack: Unauthenticated, empty message
    const id = m[1];
    if (!id && method === 'GET') return send({ totalCount: tenants.size, result: [...tenants.values()] });
    if (!id && method === 'POST') {
      if ([...tenants.values()].some((t) => t.name === body.tenant.name)) return send({ code: 6, message: 'object already exists' }, 409);
      const nid = `aaaaaaaa-0000-4000-8000-00000000000${n++}`; tenants.set(nid, { id: nid, ...body.tenant }); return send({ id: nid });
    }
    if (!tenants.has(id)) return send({ code: 5, message: 'object does not exist' }, 404);
    if (method === 'GET') return send({ tenant: tenants.get(id) });
    if (method === 'PUT') { tenants.set(id, { ...body.tenant, id }); return send({}); }
    if (method === 'DELETE') { tenants.delete(id); return send({}); }
  }
  if (u.pathname === '/api/applications') return send({ result: [{ id: 'app-1', name: 'a1' }, { id: 'app-2', name: 'a2' }] });
  if (u.pathname === '/api/device-profiles') return send({ result: [{ id: 'dp-1', name: 'p1' }] });
  return send({ result: [] });
};

const mkRes = () => { const r = { code: 200, headers: {} }; r.set = (k, v) => { r.headers[k] = v; return r; }; r.status = (c) => { r.code = c; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };
const quiet = console.error; const log = console.log;

(async () => {
  const c = require(src('controllers', 'tenant.controller.js'));
  const net = require(src('controllers', 'network.controller.js'));
  const s = require(src('services', 'chirpstackSettings.js'));
  const cs = require(src('services', 'chirpstack.service.js'));
  const call = async (fn, req) => { const r = mkRes(); console.error = () => {}; console.log = () => {}; try { await fn(req, r); } finally { console.error = quiet; console.log = log; } return r; };

  // ── the form
  assert.deepStrictEqual(c.parseBody({ name: ' Plant 1 ', description: ' x ', canHaveGateways: true, privateGatewaysUp: true, maxDeviceCount: '10', maxGatewayCount: 3, tags: { ' site ': ' north ', zone: '' }, devAddrPrefixes: [' 0000FF00/24 ', '01000000/8'] }),
    { name: 'Plant 1', description: 'x', canHaveGateways: true, privateGatewaysUp: true, privateGatewaysDown: false, maxDeviceCount: 10, maxGatewayCount: 3, tags: { site: 'north', zone: '' }, devAddrPrefixes: ['0000ff00/24', '01000000/8'] });
  const plain = c.parseBody({ name: 'a' });
  assert.deepStrictEqual([plain.canHaveGateways, plain.privateGatewaysUp, plain.privateGatewaysDown, plain.tags, plain.devAddrPrefixes], [false, false, false, {}, []], 'everything is off / empty unless sent, like in ChirpStack');
  assert.strictEqual(c.parseBody({ name: 'a', canHaveGateways: 'yes' }).canHaveGateways, false, 'only a real true switches on');
  assert.deepStrictEqual([c.parseBody({ name: 'a' }).maxDeviceCount, c.parseBody({ name: 'a', maxDeviceCount: '' }).maxGatewayCount], [0, 0], 'empty = 0 = unlimited');
  for (const [body, re] of [[{}, /Name is required/], [{ name: '  ' }, /Name is required/], [{ name: 'x'.repeat(101) }, /100/], [{ name: 'a', description: 'x'.repeat(501) }, /500/],
    [{ name: 'a', tags: [] }, /Tags must be/], [{ name: 'a', tags: { '': 'x' } }, /needs a key/], [{ name: 'a', tags: { [' k ']: '1', k: '2' } }, /twice/], [{ name: 'a', tags: { k: 'x'.repeat(201) } }, /200/], [{ name: 'a', tags: { ['k'.repeat(101)]: '1' } }, /100/],
    [{ name: 'a', tags: Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`k${i}`, 'v'])) }, /At most 50/],
    [{ name: 'a', devAddrPrefixes: 'x' }, /must be a list/], [{ name: 'a', devAddrPrefixes: ['0000ff00'] }, /must look like/], [{ name: 'a', devAddrPrefixes: ['0000ff0/24'] }, /must look like/], [{ name: 'a', devAddrPrefixes: ['0000ff00/0'] }, /must look like/],
    [{ name: 'a', devAddrPrefixes: ['0000ff00/33'] }, /must look like/], [{ name: 'a', devAddrPrefixes: ['0000gg00/24'] }, /must look like/], [{ name: 'a', devAddrPrefixes: ['0000ff00/24', '0000FF00/24'] }, /twice/],
    [{ name: 'a', devAddrPrefixes: Array.from({ length: 21 }, (_, i) => `0000${String(i).padStart(2, '0')}00/24`) }, /At most 20/],
    [{ name: 'a', maxDeviceCount: -1 }, /Max devices/], [{ name: 'a', maxDeviceCount: 1.5 }, /Max devices/], [{ name: 'a', maxGatewayCount: 'many' }, /Max gateways/], [{ name: 'a', maxGatewayCount: 2000000 }, /Max gateways/]]) {
    const r = c.parseBody(body); assert.ok(r.error && re.test(r.error), `${JSON.stringify(body)} -> ${r.error}`);
  }

  // ── list / read
  let r = await call(c.getTenants, {});
  assert.deepStrictEqual(r.body.map((t) => [t.name, t.canHaveGateways, t.maxDeviceCount]), [['Main', true, 0], ['Second', false, 50]]);
  assert.ok(calls.some((x) => x.path === '/api/tenants?search=&limit=100&offset=0'));
  r = await call(c.getTenant, { params: { id: T2 } });
  assert.deepStrictEqual(r.body, { id: T2, name: 'Second', description: '', canHaveGateways: false, privateGatewaysUp: false, privateGatewaysDown: false, maxDeviceCount: 50, maxGatewayCount: 5, tags: {}, devAddrPrefixes: [] });
  r = await call(c.getTenant, { params: { id: T1 } }); assert.deepStrictEqual(r.body.tags, { keep: 'me' }, 'the tags of the tenant are in the form');
  r = await call(c.getTenant, { params: { id: 'aaaaaaaa-0000-4000-8000-0000000000ff' } }); assert.strictEqual(r.code, 404);

  // ── create / edit
  r = await call(c.createTenant, { body: { name: 'Plant 1', description: 'north', canHaveGateways: true, privateGatewaysDown: true, maxDeviceCount: 20, tags: { site: 'north' }, devAddrPrefixes: ['0000ff00/24'] } });
  assert.strictEqual(r.code, 201); assert.strictEqual(r.body.name, 'Plant 1'); const created = r.body.id; assert.ok(tenants.has(created));
  assert.deepStrictEqual(calls.filter((x) => x.method === 'POST').at(-1).body.tenant, { name: 'Plant 1', description: 'north', canHaveGateways: true, privateGatewaysUp: false, privateGatewaysDown: true, maxGatewayCount: 0, maxDeviceCount: 20, tags: { site: 'north' }, devAddrPrefixes: ['0000ff00/24'] });
  r = await call(c.createTenant, { body: { name: 'Plant 1' } }); assert.strictEqual(r.code, 409); assert.match(r.body.error, /already exists/);
  r = await call(c.createTenant, { body: { name: '' } }); assert.strictEqual(r.code, 400);
  r = await call(c.updateTenant, { params: { id: T1 }, body: { name: 'Main renamed', description: 'changed', canHaveGateways: false, privateGatewaysUp: true, maxDeviceCount: 7, tags: { keep: 'me', more: '1' }, devAddrPrefixes: ['0000ff00/24'] } });
  assert.strictEqual(r.code, 200); assert.deepStrictEqual([tenants.get(T1).name, tenants.get(T1).canHaveGateways, tenants.get(T1).privateGatewaysUp, tenants.get(T1).maxDeviceCount], ['Main renamed', false, true, 7]);
  assert.deepStrictEqual(tenants.get(T1).tags, { keep: 'me', more: '1' }); assert.deepStrictEqual(tenants.get(T1).devAddrPrefixes, ['0000ff00/24']);
  r = await call(c.updateTenant, { params: { id: T1 }, body: { name: 'Main renamed', tags: {}, devAddrPrefixes: [] } });
  assert.deepStrictEqual([tenants.get(T1).tags, tenants.get(T1).devAddrPrefixes], [{}, []], 'emptying the tags / prefixes in the form empties them in ChirpStack');
  tenants.get(T1).tags = { keep: 'me' };
  r = await call(c.updateTenant, { params: { id: 'aaaaaaaa-0000-4000-8000-0000000000ff' }, body: { name: 'x' } }); assert.strictEqual(r.code, 404);

  // ── delete: never the tenant the dashboard works with
  r = await call(c.deleteTenant, { params: { id: T1 } });
  assert.strictEqual(r.code, 409); assert.match(r.body.error, /in use/); assert.ok(tenants.has(T1), 'nothing was deleted');
  r = await call(c.deleteTenant, { params: { id: T1.toUpperCase() } }); assert.strictEqual(r.code, 409, 'upper case does not get around it');
  r = await call(c.deleteTenant, { params: { id: created } }); assert.strictEqual(r.code, 200); assert.ok(!tenants.has(created));
  r = await call(c.deleteTenant, { params: { id: created } }); assert.strictEqual(r.code, 404, 'already gone');

  // ── the overview
  r = await call(net.getNetwork, {});
  assert.deepStrictEqual(r.body, { enabled: true, apiUrl: 'http://cs.test:8090', connected: true, error: '', canManageTenants: true, token: { set: true, hint: '…0000' }, tenant: { id: T1, name: 'Main renamed', source: '.env' }, counts: { tenants: 2, applications: 2, deviceProfiles: 1 }, tenants: [{ id: T1, name: 'Main renamed' }, { id: T2, name: 'Second' }] });
  assert.ok(!JSON.stringify(r.body).includes('env-token'), 'no token in the answer');
  await s.save({ tenantId: T2 }); cs.resetCaches();
  r = await call(net.getNetwork, {}); assert.deepStrictEqual(r.body.tenant, { id: T2, name: 'Second', source: 'Settings' });
  await s.save({ tenantId: '' }); env.CHIRPSTACK_TENANT_ID = ''; cs.resetCaches();
  r = await call(net.getNetwork, {}); assert.deepStrictEqual(r.body.tenant, { id: T1, name: 'Main renamed', source: 'first tenant' });
  env.CHIRPSTACK_TENANT_ID = T1; cs.resetCaches();

  // ── speed: the tenant list is read from ChirpStack once, however many screens ask
  const tenantListCalls = () => calls.filter((x) => x.path.startsWith('/api/tenants?search=')).length;
  calls.length = 0;
  await call(net.getNetwork, {}); r = await call(c.getTenants, {});   // the Network page asks both, one after the other
  assert.strictEqual(tenantListCalls(), 1, 'overview + tenant list = ONE ChirpStack tenant list call');
  assert.strictEqual(r.headers['X-Stale'], undefined, 'a fresh answer is not marked stale');
  // our own edits are never hidden by the cache
  r = await call(c.createTenant, { body: { name: 'Cached check' } }); const cachedId = r.body.id;
  r = await call(c.getTenants, {}); assert.ok(r.body.some((t) => t.id === cachedId), 'a created tenant is in the very next list');
  await call(c.updateTenant, { params: { id: cachedId }, body: { name: 'Cached check 2' } });
  r = await call(c.getTenants, {}); assert.ok(r.body.some((t) => t.name === 'Cached check 2'), 'an edit is in the very next list');
  await call(c.deleteTenant, { params: { id: cachedId } });
  r = await call(c.getTenants, {}); assert.ok(!r.body.some((t) => t.id === cachedId), 'a deleted tenant is gone from the very next list');
  assert.strictEqual((await call(net.getNetwork, {})).body.counts.tenants, 2, 'and the overview counts the same');

  // ── the light answer for the Topology page: the tenant in use, without asking ChirpStack
  cs.resetCaches(); calls.length = 0;
  r = await call(net.getActiveTenant, {});
  assert.deepStrictEqual(r.body, { enabled: true, tenant: { id: T1, name: '', source: '.env' } });
  assert.strictEqual(calls.length, 0, 'no ChirpStack call at all');
  await call(c.getTenants, {});   // once the list is in memory the name is filled in, still without a call
  calls.length = 0; r = await call(net.getActiveTenant, {});
  assert.deepStrictEqual(r.body.tenant, { id: T1, name: 'Main renamed', source: '.env' }); assert.strictEqual(calls.length, 0);
  assert.ok(!JSON.stringify(r.body).includes('env-token'), 'no token in the answer');
  fail.all = true; r = await call(net.getActiveTenant, {}); fail.all = false;
  assert.strictEqual(r.body.tenant.id, T1, 'ChirpStack being down does not hide the tenant in use');
  env.CHIRPSTACK_TENANT_ID = ''; cs.resetCaches(); calls.length = 0;   // no tenant set anywhere: the first tenant, looked up once
  r = await call(net.getActiveTenant, {}); await call(net.getActiveTenant, {});
  assert.strictEqual(r.body.tenant.source, 'first tenant'); assert.strictEqual(calls.filter((x) => x.path === '/api/tenants?limit=1').length, 1);
  env.CHIRPSTACK_TENANT_ID = T1; cs.resetCaches();

  // ── a ChirpStack that hangs: the overview answers within its own budget (not after 10 s per call), marked stale for a re-ask
  {
    cs.resetCaches(); fail.hang = true; const keep = setInterval(() => {}, 20); const t = Date.now();
    r = await call(net.getNetwork, {});
    fail.hang = false; clearInterval(keep);
    assert.ok(Date.now() - t < 1500, `overview took ${Date.now() - t} ms (must not wait for a hanging ChirpStack)`);
    assert.strictEqual(r.headers['X-Stale'], '1', 'the page is told to ask again');
    assert.deepStrictEqual(r.body.counts, { tenants: null, applications: null, deviceProfiles: null });
    await new Promise((res) => setTimeout(res, 50)); cs.resetCaches();
  }
  // ── kept warm by the server: after warmLists the page is answered from memory only, with no ChirpStack call and no wait
  {
    cs.resetCaches(); cs.warmLists(); await new Promise((res) => setTimeout(res, 50));
    calls.length = 0; const t = Date.now();
    r = await call(net.getNetwork, {});
    assert.strictEqual(calls.length, 0, 'warm: no ChirpStack call'); assert.ok(Date.now() - t < 50, 'warm: instant');
    assert.strictEqual(r.headers['X-Stale'], undefined); assert.strictEqual(r.body.connected, true); assert.strictEqual(r.body.counts.applications, 2);
    assert.strictEqual(typeof cs.startKeepWarm, 'function');
  }
  // ── a ChirpStack that never answers: the overview probe gives up after its own short limit (a normal call waits 10 s)
  fail.hang = true; const t0 = Date.now(); const keepAlive = setInterval(() => {}, 20);   // AbortSignal.timeout does not keep a bare script alive; a server has other handles
  const probe = await cs.testConnection({ apiUrl: env.CHIRPSTACK_API_URL, apiToken: env.CHIRPSTACK_API_TOKEN, tenantId: T1, timeoutMs: 60 });
  fail.hang = false; clearInterval(keepAlive);
  assert.strictEqual(probe.ok, false); assert.match(probe.error, /Cannot reach/); assert.ok(Date.now() - t0 < 2000, 'the short limit was used');
  cs.resetCaches();
  // a key that may not list tenants: still connected, the tenant count is unknown
  fail.tenantsList = true; r = await call(net.getNetwork, {});
  assert.strictEqual(r.body.connected, true); assert.strictEqual(r.body.counts.tenants, null); assert.strictEqual(r.body.counts.applications, 2);
  assert.strictEqual(r.body.tenant.name, 'Main renamed', 'a key of one tenant may still read its own tenant by ID: the name shows'); assert.strictEqual(r.body.tenantDetail.id, T1, 'and the row of the Tenants tab');
  assert.strictEqual(r.body.canManageTenants, false, 'connected, but the key may not manage tenants');
  // speed with a key of one tenant: the refusal and the tenant itself are remembered, the next load asks ChirpStack for nothing
  calls.length = 0; r = await call(net.getNetwork, {});
  assert.strictEqual(r.body.canManageTenants, false); assert.strictEqual(r.body.tenant.name, 'Main renamed');
  assert.strictEqual(calls.length, 0, 'second load of the page: no ChirpStack call at all (refusal, tenant, lists and check are cached)');
  r = await call(net.getNetwork, { query: { fresh: '1' } });
  assert.deepStrictEqual(calls.map((x) => x.path), ['/api/applications?tenant_id=' + T1 + '&limit=1'], 'Refresh checks the connection again, nothing else');
  // every tenant call says it plainly (ChirpStack itself only answers "Unauthenticated" with an empty message)
  for (const [fn, req] of [[c.getTenants, {}], [c.createTenant, { body: { name: 'x' } }], [c.updateTenant, { params: { id: T1 }, body: { name: 'x' } }], [c.deleteTenant, { params: { id: T2 } }]]) {
    r = await call(fn, req); assert.strictEqual(r.code, 403, fn.name); assert.match(r.body.error, /admin API key/); assert.match(r.body.error, /Network Server > API keys/); assert.ok(tenants.has(T2));
  }
  fail.tenantsList = false;
  // ChirpStack cannot be reached
  fail.all = true; cs.resetCaches(); r = await call(net.getNetwork, {});
  assert.strictEqual(r.body.connected, false); assert.match(r.body.error, /Cannot reach the ChirpStack REST API/); assert.deepStrictEqual(r.body.counts, { tenants: null, applications: null, deviceProfiles: null });
  r = await call(c.getTenants, {}); assert.strictEqual(r.code, 502); assert.match(r.body.error, /^ChirpStack: Cannot reach/);
  r = await call(c.createTenant, { body: { name: 'z' } }); assert.strictEqual(r.code, 502);
  fail.all = false;
  // sync off
  const keep = [env.CHIRPSTACK_API_URL, env.CHIRPSTACK_API_TOKEN]; env.CHIRPSTACK_API_URL = ''; env.CHIRPSTACK_API_TOKEN = '';
  r = await call(net.getNetwork, {}); assert.deepStrictEqual([r.body.enabled, r.body.connected, r.body.tenant], [false, false, null]);
  r = await call(net.getActiveTenant, {}); assert.deepStrictEqual(r.body, { enabled: false, tenant: null });
  for (const fn of [c.getTenants, c.createTenant, c.updateTenant, c.deleteTenant, c.getTenant]) { r = await call(fn, { params: { id: T1 }, body: { name: 'a' } }); assert.strictEqual(r.code, 400); assert.match(r.body.error, /backend\/\.env/); }
  [env.CHIRPSTACK_API_URL, env.CHIRPSTACK_API_TOKEN] = keep;

  console.log('network: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
