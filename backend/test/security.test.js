// Hardening checks with stubs (no database, broker or browser needed): node test/security.test.js
process.env.MQTT_HOST = 'mqtt://x'; process.env.DATABASE_URL = 'postgresql://x';
process.env.AUTH_DISABLED = 'true';
const Module = require('module'); const assert = require('assert');

// ---- fake SensorData model to see which deletes the retention job makes ----
const calls = [];
const stubs = {
  '../models/SensorData': { deleteOlderThanDays: async (days) => { calls.push('delete:' + days); return calls.length === 1 ? 5 : 0; } },
  '../models/Node': {}, '../models/Gateway': {},
  ws: { Server: function () {}, OPEN: 1 }, dotenv: { config() {} },   // packages are not needed for these checks
};
const orig = Module._load;
Module._load = function (req, ...rest) { return stubs[req] || orig.call(this, req, ...rest); };

const { securityHeaders, createRateLimiter, apiNotFound, errorHandler } = require('../src/middleware/security.js');
const { isAllowedOrigin } = require('../src/services/websocket.service.js');
const { ensureSensorDataRetention, stopRetention } = require('../src/services/retention.js');

const mkRes = () => { const r = { code: 200, headers: {} }; r.setHeader = (k, v) => { r.headers[k] = v; }; r.status = (n) => { r.code = n; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };

(async () => {
  // security headers
  let r = mkRes(); let ok = false; securityHeaders({ path: '/', headers: {} }, r, () => { ok = true; });
  assert.ok(ok); assert.strictEqual(r.headers['Referrer-Policy'], 'strict-origin-when-cross-origin', 'map tiles need a Referer'); assert.strictEqual(r.headers['X-Content-Type-Options'], 'nosniff'); assert.strictEqual(r.headers['X-Frame-Options'], 'DENY');
  assert.match(r.headers['Content-Security-Policy'], /default-src 'self'/); assert.ok(!r.headers['Strict-Transport-Security']);
  r = mkRes(); securityHeaders({ path: '/api/nodes', headers: { 'x-forwarded-proto': 'https' } }, r, () => {});
  assert.ok(!r.headers['Content-Security-Policy'], 'no CSP on API replies'); assert.match(r.headers['Strict-Transport-Security'], /max-age/);

  // rate limit
  let t = 1000; const lim = createRateLimiter({ max: 3, windowMs: 60000, now: () => t });
  const hit = (ip) => { const res = mkRes(); let passed = false; lim({ ip }, res, () => { passed = true; }); return { res, passed }; };
  assert.ok(hit('1.1.1.1').passed && hit('1.1.1.1').passed && hit('1.1.1.1').passed);
  const blocked = hit('1.1.1.1'); assert.ok(!blocked.passed); assert.strictEqual(blocked.res.code, 429); assert.ok(Number(blocked.res.headers['Retry-After']) >= 1);
  assert.ok(hit('2.2.2.2').passed, 'another IP is not affected');
  t += 61000; assert.ok(hit('1.1.1.1').passed, 'window resets');
  const off = createRateLimiter({ max: 0 }); let p = false; off({ ip: 'x' }, mkRes(), () => { p = true; }); assert.ok(p, 'max 0 = off');

  // JSON errors
  r = mkRes(); errorHandler({ type: 'entity.parse.failed' }, {}, r, () => {}); assert.strictEqual(r.code, 400);
  r = mkRes(); errorHandler({ type: 'entity.too.large' }, {}, r, () => {}); assert.strictEqual(r.code, 413);
  const log = console.error; console.error = () => {}; r = mkRes(); errorHandler(new Error('secret db detail'), {}, r, () => {}); console.error = log;
  assert.strictEqual(r.code, 500); assert.deepStrictEqual(r.body, { error: 'Internal server error' });
  r = mkRes(); apiNotFound({}, r); assert.strictEqual(r.code, 404);

  // WebSocket origin
  assert.ok(isAllowedOrigin(undefined, 'a.com', []));                       // not a browser
  assert.ok(isAllowedOrigin('https://a.com', 'a.com', []));                 // same host that serves the page
  assert.ok(isAllowedOrigin('http://localhost:5173', 'localhost:3000', [])); // development
  assert.ok(isAllowedOrigin('https://ui.example.com', 'a.com', ['https://ui.example.com']));
  assert.ok(!isAllowedOrigin('https://evil.example', 'a.com', []));
  assert.ok(!isAllowedOrigin('not a url', 'a.com', []));

  // retention: a number of days deletes old uplinks now and then on a timer; 0 deletes nothing
  const logq = console.log; console.log = () => {};
  await ensureSensorDataRetention(30, { intervalMs: 20 });
  assert.deepStrictEqual(calls, ['delete:30'], 'runs once at start');
  await new Promise((r) => setTimeout(r, 70));
  assert.ok(calls.length >= 2 && calls.every((c) => c === 'delete:30'), 'and again on the timer');
  await ensureSensorDataRetention(0);   // switched off: the timer stops
  const n = calls.length; await new Promise((r) => setTimeout(r, 60));
  assert.strictEqual(calls.length, n, 'days = 0 keeps everything and stops the job');
  await ensureSensorDataRetention(90, { intervalMs: 1e6 }); assert.strictEqual(calls[calls.length - 1], 'delete:90', 'a changed setting applies at the next start');
  stopRetention(); console.log = logq;
  console.log('security + retention: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
