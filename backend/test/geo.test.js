// Location lookup checks with stubs (no internet needed): node test/geo.test.js
const assert = require('assert');
const geo = require('../src/services/geo.service.js');
const { securityHeaders } = require('../src/middleware/security.js');

(async () => {
  // IP cleaning and private ranges
  assert.strictEqual(geo.cleanIp('::ffff:203.0.113.7'), '203.0.113.7');
  assert.strictEqual(geo.cleanIp('nonsense'), '');
  for (const ip of ['127.0.0.1', '::1', '192.168.1.20', '10.0.0.4', '172.16.5.5', '169.254.1.1', '100.64.0.1', 'fe80::1', 'fd00::2']) assert.ok(geo.isPrivateIp(ip), ip);
  for (const ip of ['8.8.8.8', '203.0.113.7', '172.32.0.1', '2606:4700::1111']) assert.ok(!geo.isPrivateIp(ip), ip);
  assert.strictEqual(geo.clientIp({ ip: '::ffff:1.2.3.4' }), '1.2.3.4');

  // a public visitor is looked up by their own IP; the first provider that works wins
  const urls = [];
  const good = { success: true, ip: '203.0.113.7', latitude: 12.9716, longitude: 77.5946, city: 'Bengaluru', region: 'Karnataka', country: 'India' };
  let r = await geo.ipLocation('203.0.113.7', { getter: async (u) => { urls.push(u); return good; } });
  assert.deepStrictEqual(urls, ['https://ipwho.is/203.0.113.7']);
  assert.strictEqual(r.city, 'Bengaluru'); assert.strictEqual(r.lan, false); assert.strictEqual(r.approximate, true);

  // a visitor on the LAN / localhost is looked up as "the caller" (the shared public address)
  geo._cache.clear(); urls.length = 0;
  r = await geo.ipLocation('192.168.1.50', { getter: async (u) => { urls.push(u); return good; } });
  assert.deepStrictEqual(urls, ['https://ipwho.is/']); assert.strictEqual(r.lan, true);

  // falls back to the next provider when one fails or has no coordinates
  geo._cache.clear();
  let n = 0;
  r = await geo.ipLocation('198.51.100.9', { getter: async (u) => {
    n++;
    if (u.includes('ipwho.is')) throw new Error('HTTP 429');
    if (u.includes('ipapi.co')) return { ip: '198.51.100.9', latitude: null, longitude: null };
    return { status: 'success', query: '198.51.100.9', lat: 51.5, lon: -0.12, city: 'London', regionName: 'England', country: 'United Kingdom' };
  } });
  assert.strictEqual(n, 3); assert.strictEqual(r.city, 'London'); assert.strictEqual(r.source, 'ip-api.com');

  // all providers fail -> clear error
  geo._cache.clear();
  await assert.rejects(geo.ipLocation('198.51.100.10', { getter: async () => { throw new Error('offline'); } }), (e) => e.code === 'GEO_UNAVAILABLE');

  // reverse geocoding
  const rev = await geo.reverseGeocode(12.9716, 77.5946, { getter: async () => ({ address: { suburb: 'Shivajinagar', city: 'Bengaluru', state: 'Karnataka', country: 'India' } }) });
  assert.deepStrictEqual(rev, { city: 'Bengaluru', region: 'Karnataka', country: 'India' });
  await assert.rejects(geo.reverseGeocode(999, 0), (e) => e.code === 'BAD_COORDS');

  // the browser must be allowed to ask for the position (this header used to forbid it)
  const h = {}; securityHeaders({ path: '/', headers: {} }, { setHeader: (k, v) => { h[k] = v; } }, () => {});
  assert.match(h['Permissions-Policy'], /geolocation=\(self\)/);

  console.log('geo.test.js OK');
})().catch((e) => { console.error(e); process.exit(1); });
