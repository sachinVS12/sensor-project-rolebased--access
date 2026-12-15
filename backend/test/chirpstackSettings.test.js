// Settings > ChirpStack: saved values win over .env, the token is sealed, changes work at once. Run: node test/chirpstackSettings.test.js
const Module = require('module');
const assert = require('assert');
const path = require('path');
const src = (...p) => path.join(__dirname, '..', 'src', ...p);

// .env side (mutable) and an in-memory "database"
const env = { CHIRPSTACK_API_URL: 'http://env.test:8090', CHIRPSTACK_API_TOKEN: 'env-token-0000', CHIRPSTACK_TENANT_ID: '', CHIRPSTACK_DEVICE_PROFILE_ID: '', AUTH_SECRET: 'a-long-random-secret' };
let doc = null;
const model = {
  findByKey: async () => doc,
  save: async (key, fields) => { doc = { key, ...(doc || {}), ...fields, updatedAt: new Date() }; return doc; },
};
const orig = Module._load;
Module._load = function (req, ...rest) {
  if (req === '../config/env') return env;
  if (req === '../models/ChirpstackSettings') return model;
  return orig.call(this, req, ...rest);
};

// a fake ChirpStack: one answer per address
const calls = [];
global.fetch = async (url, opts = {}) => {
  const u = new URL(url);
  calls.push({ host: u.host, path: u.pathname + u.search, auth: (opts.headers || {})['Grpc-Metadata-Authorization'] });
  const send = (body, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) });
  if (u.hostname === 'down.test') throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
  if (opts.headers['Grpc-Metadata-Authorization'] === 'Bearer wrong') return send({ code: 16, message: 'invalid token' }, 401);
  if (u.pathname === '/api/tenants') return send({ result: [{ id: 'aaaaaaaa-0000-0000-0000-000000000001', name: 'Main' }] });
  if (u.pathname === '/api/applications') return send({ totalCount: 3, result: [{ id: `app-of-${u.host}`, name: u.host }] });
  return send({ result: [] });
};

(async () => {
  const s = require(src('services', 'chirpstackSettings.js'));
  const cs = require(src('services', 'chirpstack.service.js'));
  const c = require(src('controllers', 'chirpstackSettings.controller.js'));
  const A = 'aaaaaaaa-0000-0000-0000-0000000000aa';

  // ── .env is the fallback
  assert.deepStrictEqual([s.get().apiUrl, s.get().apiToken, cs.isEnabled()], ['http://env.test:8090', 'env-token-0000', true]);
  let st = s.status();
  assert.deepStrictEqual([st.token.source, st.token.hint, st.enabled, st.env.tokenSet], ['env', '…0000', true, true]);
  assert.ok(!JSON.stringify(st).includes('env-token-0000'), 'the token itself is never in the status');

  // ── a saved value wins, an empty one goes back to .env
  await s.load();   // nothing saved yet
  st = await s.save({ apiUrl: 'http://ui.test:8090/', tenantId: A, apiToken: 'ui-token-1234' });
  assert.deepStrictEqual([s.get().apiUrl, s.get().tenantId, s.get().apiToken], ['http://ui.test:8090', A, 'ui-token-1234']);
  assert.deepStrictEqual([st.token.source, st.token.hint, st.encrypted, st.values.tenantId], ['ui', '…1234', true, A]);
  assert.ok(doc.apiTokenSealed.startsWith('enc:v1:') && !doc.apiTokenSealed.includes('ui-token'), 'sealed in the database');
  await s.save({ tenantId: '' });
  assert.strictEqual(s.get().tenantId, '', 'empty = use .env (which is empty here)');
  await s.save({ apiUrl: '' });
  assert.strictEqual(s.get().apiUrl, 'http://env.test:8090');
  await s.save({ apiUrl: 'http://ui.test:8090' });

  // ── the token: kept when not sent, removed on request, unreadable when the secret changes, plain without a secret
  await s.save({ tenantId: A });
  assert.strictEqual(s.get().apiToken, 'ui-token-1234', 'saving other fields keeps the token');
  const sealed = doc.apiTokenSealed;
  env.AUTH_SECRET = 'another-secret';
  await s.load(); st = s.status();
  assert.strictEqual(st.token.unreadable, true); assert.strictEqual(s.get().apiToken, 'env-token-0000', 'an unreadable token falls back to .env');
  env.AUTH_SECRET = 'a-long-random-secret';
  await s.load(); assert.strictEqual(s.get().apiToken, 'ui-token-1234'); assert.strictEqual(s.status().token.unreadable, false);
  env.AUTH_SECRET = '';
  assert.ok(s.seal('abc').startsWith('plain:')); assert.strictEqual(s.status().encrypted, false);
  assert.deepStrictEqual(s.unseal('plain:abc'), { value: 'abc', ok: true });
  assert.strictEqual(s.unseal(sealed).ok, false, 'sealed text cannot be read without the secret');
  env.AUTH_SECRET = 'a-long-random-secret';
  assert.deepStrictEqual(s.unseal(sealed), { value: 'ui-token-1234', ok: true });
  assert.strictEqual(s.unseal('enc:v1:broken').ok, false);
  await s.save({ clearToken: true });
  assert.deepStrictEqual([s.get().apiToken, s.status().token.source], ['env-token-0000', 'env']);
  await s.save({ apiToken: 'ui-token-1234' });

  // ── a change is used by the very next call, lists and the detected tenant are forgotten
  await new Promise((r) => setTimeout(r, 30)); cs.resetCaches(); calls.length = 0;   // let the background loads of the saves above finish
  const first = await cs.listApplications();
  assert.strictEqual(first[0].id, 'app-of-ui.test:8090'); assert.strictEqual(calls[0].auth, 'Bearer ui-token-1234');
  await s.save({ apiUrl: 'http://other.test:8090', apiToken: 'other-token' });
  const second = await cs.listApplications();
  assert.strictEqual(second[0].id, 'app-of-other.test:8090', 'no old list from the cache');
  assert.ok(calls.some((x) => x.host === 'other.test:8090' && x.auth === 'Bearer other-token'));
  await s.save({ apiUrl: '', apiToken: '', clearToken: true, tenantId: '' });
  assert.deepStrictEqual([s.get().apiUrl, cs.isEnabled()], ['http://env.test:8090', true]);
  // the default device profile and the gRPC address are .env only (not part of the screen)
  env.CHIRPSTACK_DEVICE_PROFILE_ID = A; process.env.CHIRPSTACK_GRPC_URL = 'http://grpc.test:8080/';
  assert.deepStrictEqual([cs.defaultDeviceProfileId(), s.get().grpcUrl], [A, 'http://grpc.test:8080']);
  assert.ok(!('deviceProfileId' in s.status().values) && !('grpcUrl' in s.status().values) && !('defaultApplicationId' in s.status().values));
  env.CHIRPSTACK_DEVICE_PROFILE_ID = ''; delete process.env.CHIRPSTACK_GRPC_URL;
  // nothing in .env either: the sync is off
  const keepEnv = { ...env }; env.CHIRPSTACK_API_URL = ''; env.CHIRPSTACK_API_TOKEN = '';
  assert.strictEqual(cs.isEnabled(), false); assert.strictEqual(s.status().enabled, false); assert.strictEqual(s.status().token.source, 'none');
  Object.assign(env, keepEnv);
  // the first tenant is detected once (also when several screens ask at the same moment), and again after a change
  env.CHIRPSTACK_TENANT_ID = '';
  await new Promise((r) => setTimeout(r, 30)); cs.resetCaches(); calls.length = 0;
  await Promise.all([cs.createApplication({ name: 'x' }), cs.createApplication({ name: 'y' })]); await cs.createApplication({ name: 'w' });
  assert.strictEqual(calls.filter((x) => x.path.startsWith('/api/tenants?limit=1')).length, 1, 'detected once');
  await s.save({ apiUrl: 'http://changed.test:8090' });
  await cs.createApplication({ name: 'z' });
  assert.strictEqual(calls.filter((x) => x.path.startsWith('/api/tenants?limit=1')).length, 2, 'detected again after a change');
  await s.save({ apiUrl: '' });

  // ── the form is checked
  const ok = c.parseBody({ apiUrl: ' http://10.0.0.5:8090/// ', tenantId: A.toUpperCase(), apiToken: ' tok ', grpcUrl: 'http://ignored', deviceProfileId: A, defaultApplicationId: A });
  assert.deepStrictEqual(ok.patch, { apiUrl: 'http://10.0.0.5:8090', tenantId: A, apiToken: 'tok' }, 'only the address, tenant and token can be saved');
  assert.deepStrictEqual(c.parseBody({}).patch, {}, 'fields that are missing stay as they are');
  for (const [body, re] of [
    [{ apiUrl: 'ftp://x' }, /http:\/\//], [{ apiUrl: 'not a url' }, /address/], [{ apiUrl: 'http://u:p@host' }, /user name/], [{ apiUrl: 'http://' + 'a'.repeat(400) }, /too long/],
    [{ tenantId: 'Main tenant' }, /Tenant ID.*not the name/],
    [{ apiToken: 'has space' }, /spaces/], [{ apiToken: 'a\nb' }, /spaces or line/], [{ apiToken: 'x'.repeat(5000) }, /too long/],
  ]) { const r = c.parseBody(body); assert.ok(r.error && re.test(r.error), `${JSON.stringify(body).slice(0, 40)} -> ${r.error}`); }
  assert.deepStrictEqual(c.parseBody({ apiToken: '   ' }).patch, {}, 'an empty token box keeps the saved token');
  assert.deepStrictEqual(c.parseBody({ clearToken: true }).patch, { clearToken: true });

  // ── the routes
  const res = () => { const r = { code: 200 }; r.status = (n) => { r.code = n; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };
  let r = res(); await c.saveSettings({ body: { tenantId: 'nope' } }, r); assert.strictEqual(r.code, 400);
  r = res(); await c.saveSettings({ body: { apiUrl: 'http://route.test:8090', apiToken: 'route-token' } }, r);
  assert.strictEqual(r.code, 200); assert.deepStrictEqual(r.body.values, { apiUrl: 'http://route.test:8090', tenantId: '' }); assert.ok(!JSON.stringify(r.body).includes('route-token'));
  r = res(); await c.getSettings({}, r); assert.strictEqual(r.body.token.source, 'ui');

  // ── test connection: with what is typed, or with what is saved
  r = res(); await c.testSettings({ body: { apiUrl: 'http://typed.test:8090', apiToken: 'typed' } }, r);
  assert.deepStrictEqual(r.body, { ok: true, message: 'Connected. First tenant: Main.' });
  r = res(); await c.testSettings({ body: { apiUrl: 'http://typed.test:8090', apiToken: 'typed', tenantId: A } }, r);
  assert.deepStrictEqual(r.body, { ok: true, message: 'Connected. This tenant has 3 applications.' });
  r = res(); await c.testSettings({ body: {} }, r); assert.strictEqual(r.body.ok, true, 'saved values');
  assert.ok(calls.at(-1).host === 'route.test:8090' && calls.at(-1).auth === 'Bearer route-token');
  r = res(); await c.testSettings({ body: { apiUrl: 'http://typed.test:8090', apiToken: 'wrong' } }, r);
  assert.strictEqual(r.body.ok, false); assert.match(r.body.error, /rejected the API key/); assert.ok(!/CHIRPSTACK_API_TOKEN/.test(r.body.error));
  r = res(); await c.testSettings({ body: { apiUrl: 'http://down.test:8090', apiToken: 'x' } }, r);
  assert.strictEqual(r.body.ok, false); assert.match(r.body.error, /Cannot reach the ChirpStack REST API at http:\/\/down\.test:8090/);
  await s.save({ apiUrl: '', clearToken: true }); keepEnv.CHIRPSTACK_API_URL = ''; env.CHIRPSTACK_API_URL = ''; env.CHIRPSTACK_API_TOKEN = '';
  r = res(); await c.testSettings({ body: {} }, r); assert.deepStrictEqual(r.body, { ok: false, error: 'Enter the ChirpStack REST API address first.' });
  r = res(); await c.testSettings({ body: { apiUrl: 'http://typed.test:8090' } }, r); assert.deepStrictEqual(r.body, { ok: false, error: 'Enter the API token first.' });

  console.log('chirpstackSettings: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
