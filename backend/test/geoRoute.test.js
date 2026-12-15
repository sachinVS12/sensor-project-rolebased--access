// /api/geo over real HTTP with the lookup services stubbed: node test/geoRoute.test.js
process.env.MQTT_HOST = 'mqtt://x'; process.env.DATABASE_URL = 'postgresql://x'; process.env.AUTH_DISABLED = 'true';
const assert = require('assert'); const http = require('http'); const express = require('express');

const asked = [];
global.fetch = async (url) => {
  asked.push(String(url));
  const body = String(url).includes('nominatim')
    ? { address: { city: 'Bengaluru', state: 'Karnataka', country: 'India' } }
    : { success: true, ip: '203.0.113.7', latitude: 12.97, longitude: 77.59, city: 'Bengaluru', region: 'Karnataka', country: 'India' };
  return { ok: true, status: 200, json: async () => body };
};

const app = express();
app.set('trust proxy', 'loopback');   // same setting as app.js
app.use('/api/geo', require('../src/routes/geo.routes'));
const get = (path, headers = {}) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port: server.address().port, path, headers }, (res) => {
    let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve({ code: res.statusCode, body: JSON.parse(b), headers: res.headers }));
  }).on('error', reject);
});
const server = app.listen(0, async () => {
  try {
    // a visitor behind the local proxy (Vite dev server): the forwarded address is the visitor's
    let r = await get('/api/geo', { 'X-Forwarded-For': '203.0.113.7' });
    assert.strictEqual(r.code, 200); assert.strictEqual(r.body.city, 'Bengaluru'); assert.strictEqual(r.headers['cache-control'], 'no-store');
    assert.ok(asked[0].endsWith('/203.0.113.7'), 'looked up the visitor, not the server: ' + asked[0]);
    // opened on this computer: no public address to look up, so the server's own is used
    asked.length = 0;
    r = await get('/api/geo');
    assert.strictEqual(r.code, 200); assert.ok(asked[0].endsWith('ipwho.is/'), asked[0]);
    // exact coordinates -> place name
    r = await get('/api/geo?lat=12.9716&lng=77.5946');
    assert.strictEqual(r.code, 200); assert.strictEqual(r.body.city, 'Bengaluru'); assert.strictEqual(r.body.approximate, false);
    // bad input
    assert.strictEqual((await get('/api/geo?lat=abc&lng=1')).code, 400);
    assert.strictEqual((await get('/api/geo?lat=91&lng=1')).code, 400);
    assert.strictEqual((await get('/api/geo?lat=5')).code, 400);
    console.log('geo route: all checks passed');
  } catch (e) { console.error(e); process.exitCode = 1; } finally { server.close(); }
});
