// The lock of Settings > ChirpStack. Run: node test/settingsLock.test.js
process.env.MQTT_HOST = 'mqtt://x'; process.env.DATABASE_URL = 'postgresql://x';
process.env.ADMIN_USERNAME = 'admin'; process.env.ADMIN_PASSWORD = 'unused-in-this-test';
const Module = require('module'); const assert = require('assert');
const { createAuth, hashPassword } = require('../src/services/auth.service.js');
const { createSettingsLock, createFailureLimiter } = require('../src/services/settingsLock.js');

const auth = createAuth({ username: 'admin', passwordHash: hashPassword('admin password 1'), secret: 'session-secret', sessionHours: 1 });
const make = (extra = {}) => createSettingsLock({ auth, authDisabled: false, secret: 'session-secret', minutes: 10, ...extra });

// ── which password
let lock = make();
assert.ok(lock.required() && !lock.separate());
assert.ok(lock.check('admin password 1')); assert.ok(!lock.check('nope')); assert.ok(!lock.check('')); assert.ok(!lock.check(undefined)); assert.ok(!lock.check(['admin password 1']));
auth.setPasswordHash(hashPassword('new admin password'));
assert.ok(lock.check('new admin password') && !lock.check('admin password 1'), 'follows the admin password when it is changed (forgot password)');
const hashed = make({ tabPasswordHash: hashPassword('tab password 1') });
assert.ok(hashed.separate() && hashed.check('tab password 1') && !hashed.check('new admin password'), 'a separate password replaces the admin password');
const plain = make({ tabPassword: 'plain tab pw' });
assert.ok(plain.check('plain tab pw') && !plain.check('plain tab p') && !plain.check('new admin password'));
// development without a login: nothing to ask, unless a tab password is set
assert.strictEqual(make({ authDisabled: true }).required(), false);
assert.strictEqual(make({ authDisabled: true, tabPassword: 'x' }).required(), true);
assert.strictEqual(make({ authDisabled: true }).isUnlocked({ headers: {} }), true);

// ── the unlock cookie
const now = 1_000_000;
const { token, expiresAt } = lock.issue('admin', now);
assert.strictEqual(expiresAt, now + 10 * 60 * 1000);
assert.ok(lock.verify(token, 'admin', now + 1000));
assert.ok(!lock.verify(token, 'admin', now + 10 * 60 * 1000 + 1), 'closes after the minutes are over');
assert.ok(!lock.verify(token, 'someone-else', now + 1000), 'tied to the logged-in user');
assert.ok(!lock.verify(token + 'x', 'admin', now + 1000) && !lock.verify('', 'admin') && !lock.verify(undefined, 'admin') && !lock.verify('a.b.c', 'admin'));
const [p, s] = token.split('.');
const forged = Buffer.from(JSON.stringify({ k: 'cs', u: 'admin', exp: now + 9e9 })).toString('base64url');
assert.ok(!lock.verify(`${forged}.${s}`, 'admin', now + 1000), 'a changed token is refused');
assert.ok(!make({ secret: 'other-secret' }).verify(token, 'admin', now + 1000), 'signed with the secret of this server');
// a session cookie can not open the lock, an unlock cookie can not log in
const session = auth.createToken('admin', now);
assert.ok(!lock.verify(session, 'admin', now + 1000), 'a session token does not unlock');
assert.strictEqual(auth.verifyToken(token, now + 1000), null, 'an unlock token is not a session');
const ck = lock.cookie(token, { secure: true });
assert.match(ck, /^sensors_cs_unlock=.+; Path=\/api\/settings; HttpOnly; SameSite=Strict; Max-Age=600; Secure$/);
assert.match(lock.clearCookie(), /^sensors_cs_unlock=; Path=\/api\/settings; HttpOnly; SameSite=Strict; Max-Age=0$/);

// ── the guard in front of the routes
const mkRes = () => { const r = { code: 200 }; r.status = (n) => { r.code = n; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };
const run = (l, req) => { const r = mkRes(); let passed = false; l.requireUnlock(req, r, () => { passed = true; }); return { passed, r }; };
let out = run(lock, { headers: {}, user: { username: 'admin' } });
assert.ok(!out.passed && out.r.code === 403 && out.r.body.locked === true && /locked/i.test(out.r.body.error), 'no cookie = locked');
const fresh = lock.issue('admin').token;
out = run(lock, { headers: { cookie: `sensors_session=abc; sensors_cs_unlock=${fresh}` }, user: { username: 'admin' } });
assert.ok(out.passed, 'the cookie opens it');
out = run(lock, { headers: { cookie: `sensors_cs_unlock=${fresh}` }, user: { username: 'other' } });
assert.ok(!out.passed && out.r.code === 403, 'another user with a copied cookie stays locked');
out = run(lock, { headers: { cookie: `sensors_cs_unlock=${lock.issue('admin', Date.now() - 11 * 60 * 1000).token}` }, user: { username: 'admin' } });
assert.ok(!out.passed, 'an old cookie stays locked');
out = run(lock, { headers: { cookie: `sensors_cs_unlock=${session}` }, user: { username: 'admin' } });
assert.ok(!out.passed, 'the login cookie value does not open it');
assert.ok(run(make({ authDisabled: true }), { headers: {} }).passed, 'development without a login: open');

// ── guessing protection: only wrong passwords count
const lim = createFailureLimiter({ max: 3, windowMs: 60_000 });
assert.strictEqual(lim.blockedFor('1.1.1.1', 0), 0);
for (let i = 0; i < 2; i++) lim.fail('1.1.1.1', 0);
assert.strictEqual(lim.blockedFor('1.1.1.1', 1000), 0, 'two wrong tries are fine');
lim.fail('1.1.1.1', 0);
assert.strictEqual(lim.blockedFor('1.1.1.1', 1000), 59, 'the third wrong try blocks');
assert.strictEqual(lim.blockedFor('2.2.2.2', 1000), 0, 'only that address');
assert.strictEqual(lim.blockedFor('1.1.1.1', 60_001), 0, 'free again after the window');
lim.fail('3.3.3.3', 0); lim.fail('3.3.3.3', 0); lim.ok('3.3.3.3'); lim.fail('3.3.3.3', 0); lim.fail('3.3.3.3', 0);
assert.strictEqual(lim.blockedFor('3.3.3.3', 1), 0, 'a right password clears the count');

// ── the controller
const orig = Module._load;
const instance = make();
Module._load = function (req, ...rest) {
  if (req === '../services/settingsLock.instance') return instance;
  return orig.call(this, req, ...rest);
};
const warn = console.warn; console.warn = () => {};
const c = require('../src/controllers/chirpstackLock.controller.js');
const mk = () => { const r = mkRes(); r.headers = {}; r.setHeader = (k, v) => { r.headers[k] = v; }; return r; };
let r = mk(); c.lockStatus({}, r);
assert.deepStrictEqual(r.body, { required: true, separatePassword: false, minutes: 10 });
r = mk(); c.unlock({ body: {}, ip: '9.9.9.9', headers: {}, user: { username: 'admin' } }, r); assert.strictEqual(r.code, 400);
r = mk(); c.unlock({ body: { password: 'x'.repeat(1001) }, ip: '9.9.9.9', headers: {} }, r); assert.strictEqual(r.code, 400);
r = mk(); c.unlock({ body: { password: ['new admin password'] }, ip: '9.9.9.9', headers: {} }, r); assert.strictEqual(r.code, 400);
r = mk(); c.unlock({ body: { password: 'wrong' }, ip: '9.9.9.9', headers: {}, user: { username: 'admin' } }, r);
assert.strictEqual(r.code, 401); assert.ok(!r.headers['Set-Cookie'], 'a wrong password gives no cookie');
r = mk(); c.unlock({ body: { password: 'new admin password' }, ip: '9.9.9.9', headers: {}, user: { username: 'admin' } }, r);
assert.strictEqual(r.code, 200); assert.strictEqual(r.body.unlocked, true); assert.ok(new Date(r.body.expiresAt) > Date.now());
assert.match(r.headers['Set-Cookie'], /^sensors_cs_unlock=.+HttpOnly; SameSite=Strict/);
const cookieValue = r.headers['Set-Cookie'].split(';')[0].split('=').slice(1).join('=');
assert.ok(instance.verify(cookieValue, 'admin'), 'the cookie opens the guarded routes for that user');
r = mk(); c.unlock({ body: { password: 'new admin password' }, ip: '9.9.9.9', headers: { 'x-forwarded-proto': 'https' }, user: { username: 'admin' } }, r);
assert.match(r.headers['Set-Cookie'], /; Secure$/);
// five wrong passwords block that address, even for the right password
for (let i = 0; i < 5; i++) { r = mk(); c.unlock({ body: { password: 'wrong' + i }, ip: '8.8.8.8', headers: {} }, r); assert.strictEqual(r.code, 401); }
r = mk(); c.unlock({ body: { password: 'new admin password' }, ip: '8.8.8.8', headers: {} }, r);
assert.strictEqual(r.code, 429); assert.ok(r.headers['Retry-After']); assert.match(r.body.error, /Too many wrong passwords/);
r = mk(); c.unlock({ body: { password: 'new admin password' }, ip: '7.7.7.7', headers: {} }, r); assert.strictEqual(r.code, 200, 'another address is not blocked');
r = mk(); c.lockNow({ headers: {} }, r); assert.match(r.headers['Set-Cookie'], /Max-Age=0/); assert.deepStrictEqual(r.body, { locked: true });
console.warn = warn;

console.log('settingsLock: all checks passed');
