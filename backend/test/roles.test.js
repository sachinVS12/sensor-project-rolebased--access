// Roles: admin (everything) / manager and user (Dashboard, Tabular View, Graph View only). No database or broker needed:
// the Managers / Users tables are stubbed, everything else is the real login, session, permission and WebSocket code.
// Run: node test/roles.test.js
process.env.MQTT_HOST = 'mqtt://x'; process.env.DATABASE_URL = 'postgresql://x';
process.env.ADMIN_USERNAME = 'admin'; process.env.ADMIN_PASSWORD = 'admin-pass-123'; process.env.AUTH_SECRET = 'r'.repeat(40);
delete process.env.AUTH_DISABLED;
const assert = require('assert'); const http = require('http'); const express = require('express'); const WebSocket = require('ws');

const { hashPassword, createAuth, COOKIE_NAME } = require('../src/services/auth.service');
const { isAllowed, LIMITED_ROLE_CALLS } = require('../src/config/rolePermissions');
const Manager = require('../src/models/Manager'); const User = require('../src/models/User');

// ---- the two tables, in memory
const rows = {
  manager: { _id: 'mgr-1', fullName: 'Mina Manager', email: 'Mina@Acme.com', passwordHash: hashPassword('manager-pass-1') },
  user: { _id: 'usr-1', fullName: 'Uma User', email: 'uma@acme.com', passwordHash: hashPassword('user-pass-1234') },
};
const tables = { manager: { model: Manager, key: 'manager' }, user: { model: User, key: 'user' } };
for (const [role, { model }] of Object.entries(tables)) {
  model.findByEmail = async (email) => (rows[role] && rows[role].email.toLowerCase() === String(email).toLowerCase() ? rows[role] : null);
  model.findById = async (id) => (rows[role] && rows[role]._id === id ? rows[role] : null);
}
const accounts = require('../src/services/accounts');
const { auth } = require('../src/services/auth.instance');
const { createRequireAuth, requireRoleAccess, originGuard } = require('../src/middleware/auth');

// ---- tokens carry the role, and a changed token is refused
const a2 = createAuth({ username: 'admin', password: 'x', secret: 's', sessionHours: 1 });
const now = Date.now();
assert.deepStrictEqual(a2.verifyToken(a2.createToken('admin', now), now + 1), { username: 'admin', role: 'admin', id: null, v: null });
const mt = a2.createToken('mina@acme.com', now, { role: 'manager', id: 'mgr-1', v: 'abc' });
assert.deepStrictEqual(a2.verifyToken(mt, now + 1), { username: 'mina@acme.com', role: 'manager', id: 'mgr-1', v: 'abc' });
assert.throws(() => a2.createToken('x', now, { role: 'root' }), /Unknown role/);
const [pl, sig] = mt.split('.');
const forged = (patch) => `${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(pl, 'base64url')), ...patch })).toString('base64url')}.${sig}`;
assert.strictEqual(a2.verifyToken(forged({ r: undefined }), now + 1), null, 'a manager token cannot be turned into an admin token');
assert.strictEqual(a2.verifyToken(forged({ r: 'user' }), now + 1), null, 'nor into another role');
const unsigned = (body) => { const p = Buffer.from(JSON.stringify(body)).toString('base64url'); return `${p}.${require('crypto').createHmac('sha256', 's').update(p).digest('base64url')}`; };
assert.strictEqual(a2.verifyToken(unsigned({ u: 'x', iat: now, exp: now + 1e6, r: 'superuser', i: '1' }), now + 1), null, 'unknown role refused even when signed');
assert.strictEqual(a2.verifyToken(unsigned({ u: 'x', iat: now, exp: now + 1e6, r: 'manager' }), now + 1), null, 'a manager token without an id is refused');

// ---- what each role may call
const must = (role, method, path, expected) => assert.strictEqual(isAllowed(role, method, path), expected, `${role} ${method} ${path}`);
for (const role of ['manager', 'user']) {
  for (const [m, p] of LIMITED_ROLE_CALLS) { must(role, m, p, true); must(role, m, p + '/', true); must(role, m, p.toUpperCase(), true); }
  must(role, 'GET', '/dashboard', true); must(role, 'GET', '/nodes', true); must(role, 'GET', '/latest', true);
  for (const [m, p] of [['POST', '/nodes'], ['DELETE', '/nodes'], ['GET', '/nodes/0011223344556677'], ['PUT', '/nodes/x'], ['PATCH', '/nodes/x/disabled'], ['GET', '/gateways'], ['POST', '/gateways'],
<<<<<<< HEAD
    ['GET', '/downlinks'], ['POST', '/downlinks'], ['GET', '/managers'], ['POST', '/managers'], ['GET', '/users'], ['GET', '/companies'], ['GET', '/digital-meters'], ['POST', '/digital-meters'], ['DELETE', '/digital-meters/x'], ['GET', '/tenants'], ['GET', '/settings'],
    ['GET', '/settings/tenant-credentials'], ['GET', '/backup'], ['DELETE', '/profile'], ['POST', '/profile'], ['GET', '/network'], ['GET', '/topology'], ['GET', '/analysis'],
    ['GET', '/applications'], ['GET', '/device-profiles'], ['GET', '/feed-data'], ['GET', '/chirpstack/status'], ['POST', '/dashboard'], ['DELETE', '/preferences'], ['GET', '/'], ['GET', '/nodes/../gateways']]) must(role, m, p, false);
}
must('admin', 'DELETE', '/gateways/x', true); must('admin', 'GET', '/digital-meters', true); must('admin', 'GET', '/settings', true);
=======
    ['GET', '/downlinks'], ['POST', '/downlinks'], ['GET', '/managers'], ['POST', '/managers'], ['GET', '/users'], ['GET', '/companies'], ['GET', '/tenants'], ['GET', '/settings'],
    ['GET', '/settings/tenant-credentials'], ['GET', '/backup'], ['DELETE', '/profile'], ['POST', '/profile'], ['GET', '/network'], ['GET', '/topology'], ['GET', '/analysis'],
    ['GET', '/applications'], ['GET', '/device-profiles'], ['GET', '/feed-data'], ['GET', '/chirpstack/status'], ['POST', '/dashboard'], ['DELETE', '/preferences'], ['GET', '/'], ['GET', '/nodes/../gateways']]) must(role, m, p, false);
}
must('admin', 'DELETE', '/gateways/x', true); must('admin', 'GET', '/settings', true);
>>>>>>> origin/main
must('guest', 'GET', '/dashboard', false); must(undefined, 'GET', '/dashboard', false);

// ---- the real server chain over HTTP: /api/auth + login check + permission check
const app = express();
app.use(express.json());
app.use('/api', originGuard);
app.use('/api/auth', require('../src/routes/auth.routes'));
const everything = express.Router(); everything.use((req, res) => res.json({ ok: true, path: req.path }));   // stands for all real routes
app.use('/api', createRequireAuth(auth, { accounts }), requireRoleAccess, everything);
const server = app.listen(0);
const port = server.address().port;

const call = (method, path, { body, cookie } = {}) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : null;
  const req = http.request({ host: '127.0.0.1', port, path, method, headers: { ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}), ...(cookie ? { cookie } : {}) } }, (res) => {
    let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve({ code: res.statusCode, body: b ? JSON.parse(b) : null, cookie: (res.headers['set-cookie'] || [])[0] }));
  });
  req.on('error', reject); if (data) req.write(data); req.end();
});
const login = async (username, password) => {
  const r = await call('POST', '/api/auth/login', { body: { username, password } });
  return { ...r, session: r.cookie ? r.cookie.split(';')[0] : null };
};
const quiet = console.warn; console.warn = () => {};

(async () => {
  try {
    // admin: as before
    const admin = await login('admin', 'admin-pass-123');
    assert.strictEqual(admin.code, 200); assert.deepStrictEqual(admin.body.user, { username: 'admin', role: 'admin' });
    assert.deepStrictEqual((await call('GET', '/api/auth/me', { cookie: admin.session })).body.user, { username: 'admin', role: 'admin' });
    for (const p of ['/api/gateways', '/api/settings', '/api/managers', '/api/nodes/0011223344556677', '/api/dashboard']) assert.strictEqual((await call('GET', p, { cookie: admin.session })).code, 200, `admin ${p}`);
    assert.strictEqual((await call('DELETE', '/api/gateways/x', { cookie: admin.session })).code, 200);

    // manager: signs in with the e-mail (any case), sees the three pages' data only
    const mgr = await login('MINA@acme.com', 'manager-pass-1');
    assert.strictEqual(mgr.code, 200); assert.deepStrictEqual(mgr.body.user, { username: 'mina@acme.com', role: 'manager', name: 'Mina Manager' });
    assert.ok(/HttpOnly/.test(mgr.cookie) && new RegExp(`^${COOKIE_NAME}=`).test(mgr.cookie));
    assert.deepStrictEqual((await call('GET', '/api/auth/me', { cookie: mgr.session })).body.user, { username: 'mina@acme.com', role: 'manager', name: 'Mina Manager' });
    for (const p of ['/api/dashboard', '/api/nodes', '/api/latest', '/api/geo', '/api/preferences', '/api/profile']) assert.strictEqual((await call('GET', p, { cookie: mgr.session })).code, 200, `manager ${p}`);
    assert.strictEqual((await call('PUT', '/api/preferences', { cookie: mgr.session, body: { theme: 'x' } })).code, 200);
    assert.strictEqual((await call('PUT', '/api/profile', { cookie: mgr.session, body: {} })).code, 200, 'a manager may save their own profile');
<<<<<<< HEAD
    for (const [m, p] of [['GET', '/api/gateways'], ['POST', '/api/nodes'], ['DELETE', '/api/nodes/x'], ['GET', '/api/managers'], ['GET', '/api/users'], ['GET', '/api/settings'], ['GET', '/api/digital-meters'],
=======
    for (const [m, p] of [['GET', '/api/gateways'], ['POST', '/api/nodes'], ['DELETE', '/api/nodes/x'], ['GET', '/api/managers'], ['GET', '/api/users'], ['GET', '/api/settings'],
>>>>>>> origin/main
      ['GET', '/api/backup'], ['DELETE', '/api/profile'], ['POST', '/api/downlinks'], ['GET', '/api/nodes/0011223344556677']]) {
      const r = await call(m, p, { cookie: mgr.session }); assert.strictEqual(r.code, 403, `manager ${m} ${p}`); assert.match(r.body.error, /does not have access/);
    }

    // user: same three pages
    const usr = await login('uma@acme.com', 'user-pass-1234');
    assert.deepStrictEqual(usr.body.user, { username: 'uma@acme.com', role: 'user', name: 'Uma User' });
    assert.strictEqual((await call('GET', '/api/latest', { cookie: usr.session })).code, 200);
    assert.strictEqual((await call('GET', '/api/gateways', { cookie: usr.session })).code, 403);

    // wrong password / unknown e-mail / no cookie / admin password on a manager e-mail
    assert.strictEqual((await login('mina@acme.com', 'wrong-pass-1')).code, 401);
    assert.strictEqual((await login('nobody@acme.com', 'manager-pass-1')).code, 401);
    assert.strictEqual((await login('mina@acme.com', 'admin-pass-123')).code, 401);
    assert.strictEqual((await call('GET', '/api/dashboard')).code, 401);

    // the same e-mail on both pages: the password tells which one
    rows.user = { ...rows.user, email: 'mina@acme.com' }; accounts.forget('user', 'usr-1');
    assert.strictEqual((await login('mina@acme.com', 'user-pass-1234')).body.user.role, 'user');
    assert.strictEqual((await login('mina@acme.com', 'manager-pass-1')).body.user.role, 'manager');
    rows.user = { ...rows.user, email: 'uma@acme.com' }; accounts.forget('user', 'usr-1');

    // a changed password ends the open session of that person (the admin's edit forgets the kept answer)
    assert.strictEqual((await call('GET', '/api/dashboard', { cookie: mgr.session })).code, 200);
    rows.manager = { ...rows.manager, passwordHash: hashPassword('new-manager-pass-1') }; accounts.forget('manager', 'mgr-1');
    assert.strictEqual((await call('GET', '/api/dashboard', { cookie: mgr.session })).code, 401, 'old session ended by the new password');
    assert.strictEqual((await call('GET', '/api/auth/me', { cookie: mgr.session })).code, 401);
    const mgr2 = await login('mina@acme.com', 'new-manager-pass-1');
    assert.strictEqual((await call('GET', '/api/dashboard', { cookie: mgr2.session })).code, 200, 'the new password works');

    // a deleted person is signed out
    const delSession = usr.session; rows.user = null; accounts.forget('user', 'usr-1');
    assert.strictEqual((await call('GET', '/api/dashboard', { cookie: delSession })).code, 401, 'deleted user');
    assert.strictEqual((await login('uma@acme.com', 'user-pass-1234')).code, 401);

    // a manager session cookie with the role changed to admin is refused (the signature no longer fits)
    const tok = decodeURIComponent(mgr2.session.split('=')[1]); const [p0, s0] = tok.split('.');
    const body = JSON.parse(Buffer.from(p0, 'base64url')); delete body.r; delete body.i; delete body.v;
    const fake = `${COOKIE_NAME}=${Buffer.from(JSON.stringify(body)).toString('base64url')}.${s0}`;
    assert.strictEqual((await call('GET', '/api/gateways', { cookie: fake })).code, 401);

    // ---- live feed: uplinks for everybody, server log + downlinks for the admin only
    const ws = require('../src/services/websocket.service');
    const wsServer = http.createServer(); ws.initWebSocket(wsServer);
    await new Promise((r) => wsServer.listen(0, r));
    const connect = (cookie) => new Promise((resolve, reject) => {
      const got = []; const sock = new WebSocket(`ws://127.0.0.1:${wsServer.address().port}/socket`, { headers: { cookie } });
      sock.on('message', (m) => got.push(JSON.parse(String(m)))); sock.on('open', () => resolve({ sock, got })); sock.on('error', reject);
    });
    const wAdmin = await connect(admin.session); const wMgr = await connect(mgr2.session);
    await assert.rejects(connect(''), /401|Unexpected server response/, 'no session, no live feed');
    const log = console.log; console.log = () => {};
    ws.broadcastLog('server secret log line');
    ws.broadcastDownlinkUpdate({ id: 'd1' }, 'created');
    ws.broadcastSensorData({ devEui: '0011223344556677', rssi: -50 });
    console.log = log;
    await new Promise((r) => setTimeout(r, 150));
    assert.deepStrictEqual(wAdmin.got.map((m) => m.type || 'uplink'), ['log', 'downlink', 'uplink'], 'admin gets everything');
    assert.deepStrictEqual(wMgr.got.map((m) => m.type || 'uplink'), ['uplink'], 'a manager gets the uplinks only');
    wAdmin.sock.terminate(); wMgr.sock.terminate(); ws.closeWebSocket(); wsServer.close();

    console.warn = quiet;
    console.log('roles: all checks passed');
  } catch (e) { console.warn = quiet; console.error(e); process.exitCode = 1; } finally { server.close(); setTimeout(() => process.exit(process.exitCode || 0), 200).unref(); }
})();
