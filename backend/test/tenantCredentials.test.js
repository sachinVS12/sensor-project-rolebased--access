// Settings > Tenant Keys on the server: encryption, input checks, ChirpStack validation, what the browser may see.
// Run: node test/tenantCredentials.test.js  (no database and no ChirpStack needed)
process.env.CREDENTIALS_ENCRYPTION_KEY = 'a'.repeat(64);
const Module = require('module'); const assert = require('assert'); const path = require('path');

const T1 = '1b2c3d4e-0000-4000-8000-123456789abc'; const T2 = '2b2c3d4e-0000-4000-8000-123456789abc';
const KEYID = '9f8e7d6c-0000-4000-8000-aaaaaaaaaaaa';
const jwt = (claims) => ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'c2lnbmF0dXJl'].join('.');
const TOKEN = jwt({ aud: 'as', iss: 'as', sub: KEYID, typ: 'key' });

const rows = []; const csCalls = []; const settingsSaves = [];
let csAnswer = { ok: true, tenantName: 'Factory', applicationCount: 3 };
const model = {
  list: async () => rows.map(({ apiTokenEnc, ...safe }) => safe),   // like the real list: no token column
  findById: async (id) => rows.find((r) => r._id === id) || null,
  findByTenantId: async (t) => rows.find((r) => r.tenantId === t) || null,
  create: async (f) => { const { id, ...rest } = f; const r = { _id: id, createdAt: new Date(), updatedAt: new Date(), ...rest }; rows.push(r); return { ...r }; },
  update: async (id, f) => { const r = rows.find((x) => x._id === id); Object.assign(r, f); return { ...r }; },
  remove: async (id) => { const i = rows.findIndex((r) => r._id === id); return i < 0 ? null : rows.splice(i, 1)[0]; },
  markValidation: async (id, ok) => { const r = rows.find((x) => x._id === id); r.lastValidationOk = ok; r.lastValidatedAt = new Date(); return { ...r }; },
};
const stubs = {
  '../models/TenantCredential': model,
  './chirpstack.service': { validateTenantKey: async (a) => { csCalls.push(a); return typeof csAnswer === 'function' ? csAnswer(a) : csAnswer; } },
  './chirpstackSettings': { save: async (patch) => { settingsSaves.push(patch); return {}; } },
  '../services/settingsLock.instance': { requireUnlock: (req, res, next) => next() },
};
// a tiny stand-in for express.Router that only remembers the order of what was registered
const fakeExpress = { Router: () => {
  const stack = []; const r = { stack, param() {}, use: (fn) => stack.push({ name: fn.name }) };
  for (const m of ['get', 'post', 'put', 'delete']) r[m] = (path) => stack.push({ route: { path, methods: { [m]: true } } });
  return r;
} };
stubs.express = fakeExpress;
const orig = Module._load;
Module._load = function (req, ...rest) { return stubs[req] || orig.call(this, req, ...rest); };
const src = (...p) => path.join(__dirname, '..', 'src', ...p);
const cc = require(src('services', 'credentialCrypto.js')); const svc = require(src('services', 'tenantCredentials.js'));
const rejects = (p, status, re) => assert.rejects(p, (e) => e instanceof svc.CredentialError && e.status === status && re.test(e.message));
const res = () => { const r = { code: 200, headers: {}, body: undefined, setHeader(k, v) { r.headers[k] = v; }, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; return r; };

(async () => {
  // ── AES-256-GCM
  const sealed = cc.encrypt(TOKEN, 'row-1');
  assert.ok(/^v1:[^:]+:[^:]+:[^:]+$/.test(sealed) && !sealed.includes(TOKEN) && !sealed.includes(TOKEN.slice(20, 40)), 'the token is not readable in what is stored');
  assert.strictEqual(cc.decrypt(sealed, 'row-1'), TOKEN);
  assert.notStrictEqual(cc.encrypt(TOKEN, 'row-1'), sealed, 'a new random IV every time');
  assert.throws(() => cc.decrypt(sealed, 'row-2'), /cannot be decrypted/, 'bound to its row: copied to another row it is useless');
  const parts = sealed.split(':'); parts[3] = Buffer.from('x' + Buffer.from(parts[3], 'base64').toString('latin1').slice(1), 'latin1').toString('base64');
  assert.throws(() => cc.decrypt(parts.join(':'), 'row-1'), /cannot be decrypted/, 'a changed ciphertext is refused');
  assert.throws(() => cc.decrypt(sealed, 'row-1', Buffer.alloc(32, 7)), /cannot be decrypted/, 'a different key cannot read it');
  assert.throws(() => cc.decrypt('plain:abc', 'row-1'), /unknown format/);
  for (const bad of ['', 'abc', 'g'.repeat(64), 'a'.repeat(62)]) assert.throws(() => cc.loadKey(bad), cc.CredentialKeyError);
  assert.strictEqual(cc.loadKey(Buffer.alloc(32, 1).toString('base64')).length, 32, 'base64 keys work too');

  // ── input
  assert.strictEqual(svc.cleanName('  Main   Factory '), 'Main Factory');
  assert.throws(() => svc.cleanName('   '), /Enter the Tenant Name/); assert.throws(() => svc.cleanName('x'.repeat(101)), /too long/); assert.throws(() => svc.cleanName({}), /Enter/);
  assert.strictEqual(svc.cleanTenantId(` ${T1.toUpperCase()} `), T1); assert.throws(() => svc.cleanTenantId('Main factory'), /not the name/);
  assert.strictEqual(svc.cleanToken(`Bearer ${TOKEN}`), TOKEN);
  for (const bad of ['', 'short', 'a b '.repeat(10), 'x'.repeat(5000), 'tok\nen'.repeat(5)]) assert.throws(() => svc.cleanToken(bad));
  assert.strictEqual(svc.apiKeyIdOf(TOKEN), KEYID); assert.strictEqual(svc.apiKeyIdOf('not-a-jwt'), ''); assert.strictEqual(svc.apiKeyIdOf(jwt({ typ: 'user', sub: KEYID })), '');

  // ── validate (nothing saved)
  const v = await svc.validateNew({ tenantId: T1, apiToken: TOKEN });
  assert.deepStrictEqual(v, { valid: true, tenantId: T1, tenantName: 'Factory', applicationCount: 3, apiKeyId: KEYID }); assert.strictEqual(rows.length, 0);
  csAnswer = { ok: false, kind: 'rejected', error: 'ChirpStack rejected this API token for this tenant.' };
  await rejects(svc.validateNew({ tenantId: T1, apiToken: TOKEN }), 422, /rejected/);
  csAnswer = { ok: false, kind: 'unreachable', error: 'Cannot reach ChirpStack' }; await rejects(svc.validateNew({ tenantId: T1, apiToken: TOKEN }), 502, /reach/);
  csAnswer = { ok: false, kind: 'no-address', error: 'Enter the address' }; await rejects(svc.validateNew({ tenantId: T1, apiToken: TOKEN }), 400, /address/);

  // ── create: a refused token is never stored; a good one is stored encrypted and never returned
  csAnswer = { ok: false, kind: 'rejected', error: 'refused' };
  await rejects(svc.create({ tenantName: 'Factory', tenantId: T1, apiToken: TOKEN }, 'admin'), 422, /refused/); assert.strictEqual(rows.length, 0, 'nothing saved when ChirpStack refuses');
  csAnswer = { ok: true, tenantName: 'Factory', applicationCount: 3 };
  const saved = await svc.create({ tenantName: ' Factory ', tenantId: T1.toUpperCase(), apiToken: TOKEN }, 'admin');
  assert.strictEqual(rows.length, 1); assert.deepStrictEqual(csCalls.pop(), { tenantId: T1, apiToken: TOKEN }, 'ChirpStack is asked with the typed token and tenant');
  assert.ok(rows[0].apiTokenEnc.startsWith('v1:') && !rows[0].apiTokenEnc.includes(TOKEN), 'stored encrypted');
  assert.strictEqual(cc.decrypt(rows[0].apiTokenEnc, rows[0]._id), TOKEN, 'the row id is part of the encryption');
  assert.deepStrictEqual(Object.keys(saved).sort(), ['_id', 'apiKeyId', 'createdAt', 'createdBy', 'lastValidatedAt', 'lastValidationOk', 'tenantId', 'tenantName', 'updatedAt']);
  assert.strictEqual(saved.apiKeyId, KEYID); assert.strictEqual(saved.createdBy, 'admin'); assert.strictEqual(saved.lastValidationOk, true);
  assert.ok(!JSON.stringify(await svc.list()).includes('apiToken') && !JSON.stringify(await svc.list()).includes('v1:'), 'the list never carries a token, not even encrypted');
  await rejects(svc.create({ tenantName: 'Again', tenantId: T1, apiToken: TOKEN }, 'admin'), 409, /already saved/);
  csCalls.length = 0; const noKeyEnv = process.env.CREDENTIALS_ENCRYPTION_KEY; delete process.env.CREDENTIALS_ENCRYPTION_KEY;
  await assert.rejects(svc.create({ tenantName: 'N', tenantId: T2, apiToken: TOKEN }, 'a'), cc.CredentialKeyError); assert.strictEqual(csCalls.length, 0, 'no key: ChirpStack is not even asked');
  process.env.CREDENTIALS_ENCRYPTION_KEY = noKeyEnv;

  // ── reveal / revalidate
  assert.deepStrictEqual(await svc.reveal(saved._id), { apiToken: TOKEN, tenantName: 'Factory' });
  await rejects(svc.reveal('00000000-0000-4000-8000-000000000000'), 404, /not found/);
  csAnswer = { ok: false, kind: 'rejected', error: 'revoked' };
  const rv = await svc.revalidate(saved._id); assert.strictEqual(rv.valid, false); assert.strictEqual(rv.credential.lastValidationOk, false, 'a revoked token is marked');
  csAnswer = { ok: false, kind: 'unreachable', error: 'down' }; await rejects(svc.revalidate(saved._id), 502, /down/); assert.strictEqual(rows[0].lastValidationOk, false, 'an unreachable server does not change the mark');
  csAnswer = { ok: true, tenantName: '', applicationCount: 0 }; assert.strictEqual((await svc.revalidate(saved._id)).valid, true);

  // ── update
  csCalls.length = 0;
  let u = await svc.update(saved._id, { tenantName: 'Factory 2', tenantId: T1 });
  assert.strictEqual(u.tenantName, 'Factory 2'); assert.strictEqual(csCalls.length, 0, 'only the name changed: no check, token untouched');
  assert.strictEqual(cc.decrypt(rows[0].apiTokenEnc, rows[0]._id), TOKEN);
  const TOKEN2 = jwt({ sub: '5f8e7d6c-0000-4000-8000-bbbbbbbbbbbb', typ: 'key', n: 2 });
  u = await svc.update(saved._id, { tenantName: 'Factory 2', tenantId: T1, apiToken: TOKEN2 });
  assert.strictEqual(csCalls.length, 1); assert.strictEqual(u.apiKeyId, '5f8e7d6c-0000-4000-8000-bbbbbbbbbbbb'); assert.strictEqual(cc.decrypt(rows[0].apiTokenEnc, rows[0]._id), TOKEN2, 'new token replaces the old');
  csCalls.length = 0; u = await svc.update(saved._id, { tenantName: 'Factory 2', tenantId: T2 });   // new tenant: the saved token is checked for it
  assert.deepStrictEqual(csCalls, [{ tenantId: T2, apiToken: TOKEN2 }]); assert.strictEqual(u.tenantId, T2);
  csAnswer = { ok: false, kind: 'rejected', error: 'wrong tenant' };
  await rejects(svc.update(saved._id, { tenantName: 'X', tenantId: T1 }), 422, /wrong tenant/); assert.strictEqual(rows[0].tenantId, T2, 'a refused change changes nothing');
  csAnswer = { ok: true, tenantName: '', applicationCount: 0 };
  await svc.create({ tenantName: 'Other', tenantId: T1, apiToken: TOKEN }, 'admin');
  await rejects(svc.update(saved._id, { tenantName: 'X', tenantId: T1 }), 409, /another entry/);
  await rejects(svc.update('00000000-0000-4000-8000-000000000000', { tenantName: 'X', tenantId: T1 }), 404, /not found/);

  // ── delete
  await svc.remove(saved._id); assert.strictEqual(rows.length, 1); await rejects(svc.remove(saved._id), 404, /not found/);

  // ── HTTP layer
  const c = require(src('controllers', 'tenantCredentials.controller.js'));
  const log = console.log; console.log = () => {}; const err = console.error; console.error = () => {};
  const row = rows[0];
  let r = res(); await c.reveal({ params: { id: row._id }, user: { username: 'admin' } }, r);
  assert.strictEqual(r.code, 200); assert.strictEqual(r.headers['Cache-Control'], 'no-store'); assert.strictEqual(r.body.apiToken, TOKEN);
  r = res(); await c.create({ body: { tenantName: '', tenantId: T2, apiToken: TOKEN }, user: { username: 'admin' } }, r); assert.strictEqual(r.code, 400);
  r = res(); await c.create({ body: null, user: {} }, r); assert.strictEqual(r.code, 400, 'no body is a 400, not a crash');
  r = res(); delete process.env.CREDENTIALS_ENCRYPTION_KEY; await c.create({ body: { tenantName: 'N', tenantId: T2, apiToken: TOKEN }, user: {} }, r);
  assert.strictEqual(r.code, 503); assert.match(r.body.error, /CREDENTIALS_ENCRYPTION_KEY/); process.env.CREDENTIALS_ENCRYPTION_KEY = noKeyEnv;
  process.env.CREDENTIALS_ENCRYPTION_KEY = 'b'.repeat(64);   // another key: the saved token cannot be read any more
  r = res(); await c.reveal({ params: { id: row._id }, user: { username: 'admin' } }, r); assert.strictEqual(r.code, 409); assert.strictEqual(r.body.kind, 'unreadable'); assert.ok(!JSON.stringify(r.body).includes(TOKEN));
  process.env.CREDENTIALS_ENCRYPTION_KEY = noKeyEnv;
  for (let i = 0; i < 40; i++) { r = res(); await c.reveal({ params: { id: row._id }, user: { username: 'flood' } }, r); }
  assert.strictEqual(r.code, 429); assert.ok(Number(r.headers['Retry-After']) > 0, 'token requests are limited per user');
  r = res(); await c.reveal({ params: { id: row._id }, user: { username: 'admin' } }, r); assert.strictEqual(r.code, 200, 'another user is not affected');
  console.log = log; console.error = err;

  // ── activate: the saved Tenant ID + token become the ChirpStack settings, checked first, the token never in the answer
  {
    const aid = '3b2c3d4e-0000-4000-8000-123456789abc'; const T3 = '3b2c3d4e-0000-4000-8000-aaaaaaaaaaaa';
    rows.push({ _id: aid, tenantName: 'Plant B', tenantId: T3, apiKeyId: '', apiTokenEnc: cc.encrypt(TOKEN, aid), createdAt: new Date(), updatedAt: new Date() });
    settingsSaves.length = 0; csCalls.length = 0; csAnswer = { ok: true, tenantName: 'Plant B', applicationCount: 1 };
    const a = await svc.activate(aid);
    assert.deepStrictEqual(a, { activated: true, tenantId: T3, tenantName: 'Plant B' });
    assert.deepStrictEqual(settingsSaves, [{ tenantId: T3, apiToken: TOKEN }], 'the saved ID and the decrypted token go to the ChirpStack settings');
    assert.strictEqual(csCalls[0].tenantId, T3); assert.strictEqual(csCalls[0].apiToken, TOKEN, 'checked with ChirpStack before it is applied');
    assert.ok(!JSON.stringify(a).includes(TOKEN), 'the answer holds no token');
    // a token ChirpStack rejects never replaces the working connection
    settingsSaves.length = 0; csAnswer = { ok: false, kind: 'rejected', error: 'ChirpStack rejected this API token for this tenant.' };
    await rejects(svc.activate(aid), 422, /not activated/);
    assert.strictEqual(settingsSaves.length, 0); assert.strictEqual(rows.find((r) => r._id === aid).lastValidationOk, false);
    // ChirpStack not reachable: nothing changes either
    csAnswer = { ok: false, kind: 'unreachable', error: 'Cannot reach ChirpStack' };
    await rejects(svc.activate(aid), 502, /Cannot reach/); assert.strictEqual(settingsSaves.length, 0);
    await rejects(svc.activate('00000000-0000-4000-8000-000000000000'), 404, /not found/);
    csAnswer = { ok: true, tenantName: 'Factory', applicationCount: 3 };
    rows.splice(rows.findIndex((r) => r._id === aid), 1);
  }

  // routes: all of them behind the unlock lock and the id check
  const router = require(src('routes', 'tenantCredentials.routes.js'));
  const layers = router.stack.map((l) => (l.route ? `${Object.keys(l.route.methods)[0].toUpperCase()} ${l.route.path}` : l.name));
  assert.strictEqual(layers[0], 'requireUnlock', 'the lock comes before every route');
  assert.deepStrictEqual(layers.slice(1), ['GET /', 'POST /validate', 'POST /', 'PUT /:id', 'POST /:id/validate', 'POST /:id/activate', 'GET /:id/token', 'DELETE /:id']);

  console.log('tenant credentials (server): all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
