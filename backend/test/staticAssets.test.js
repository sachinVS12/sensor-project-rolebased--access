// Compression and cache headers over real HTTP with a temporary "dist" folder: node test/staticAssets.test.js
const assert = require('assert'); const http = require('http'); const fs = require('fs'); const os = require('os'); const path = require('path'); const zlib = require('zlib');
const express = require('express'); const compression = require('compression');
const { setStaticHeaders } = require('../src/middleware/staticAssets');

const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'dist-'));
fs.mkdirSync(path.join(dist, 'assets'));
const big = 'console.log("hello");\n'.repeat(2000);
fs.writeFileSync(path.join(dist, 'assets', 'index-AbC123.js'), big);
fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><html><body>' + 'x'.repeat(3000) + '</body></html>');
fs.writeFileSync(path.join(dist, 'favicon.ico'), 'ico');

const app = express();
app.use(compression());
app.use(express.static(dist, { setHeaders: setStaticHeaders }));
const get = (p, headers = {}) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port: server.address().port, path: p, headers }, (res) => {
    const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve({ res, body: Buffer.concat(chunks) }));
  }).on('error', reject);
});
const server = app.listen(0, async () => {
  try {
    let { res, body } = await get('/assets/index-AbC123.js', { 'Accept-Encoding': 'gzip' });
    assert.strictEqual(res.headers['cache-control'], 'public, max-age=31536000, immutable');
    assert.strictEqual(res.headers['content-encoding'], 'gzip');
    assert.strictEqual(zlib.gunzipSync(body).toString(), big);
    assert.ok(body.length < big.length / 10, 'scripts shrink a lot: ' + body.length + ' of ' + big.length);
    ({ res } = await get('/index.html', { 'Accept-Encoding': 'gzip' }));
    assert.strictEqual(res.headers['cache-control'], 'no-cache');
    assert.strictEqual(res.headers['content-encoding'], 'gzip');
    ({ res } = await get('/'));   // the page at "/" is index.html as well
    assert.strictEqual(res.headers['cache-control'], 'no-cache');
    ({ res } = await get('/favicon.ico'));
    assert.strictEqual(res.headers['cache-control'], 'public, max-age=3600');
    ({ res, body } = await get('/assets/index-AbC123.js'));   // a client that does not ask for gzip gets plain text
    assert.ok(!res.headers['content-encoding']); assert.strictEqual(body.toString(), big);
    console.log('static assets: all checks passed');
  } catch (e) { console.error(e); process.exitCode = 1; } finally { server.close(); fs.rmSync(dist, { recursive: true, force: true }); }
});
