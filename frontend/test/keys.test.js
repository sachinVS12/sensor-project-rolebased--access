// Generated EUIs and keys. Run: node test/keys.test.js
import assert from 'node:assert';
import { randomHex, generateEui, generateAppKey, isEui, isAppKey } from '../src/utils/keys.js';

const euis = new Set();
for (let i = 0; i < 200; i++) {
    const e = generateEui(); const k = generateAppKey();
    assert.match(e, /^[0-9a-f]{16}$/); assert.match(k, /^[0-9a-f]{32}$/);
    assert.ok(isEui(e) && isAppKey(k));
    euis.add(e);
}
assert.strictEqual(euis.size, 200, 'no repeats');
assert.strictEqual(randomHex(3).length, 6);
assert.ok(isEui(' 0011AABB44556677 ') && !isEui('0011') && !isEui('zz11223344556677') && !isEui(null));
assert.ok(isAppKey('0'.repeat(32)) && !isAppKey('0'.repeat(31)) && !isAppKey(''));
// pages must not use APIs that only exist on https / localhost: they break for anyone opening http://<server IP>:port
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
for (const f of walk(path.join(__dirname, '../src')).filter((f) => /\.jsx?$/.test(f))) {
  const src = fs.readFileSync(f, 'utf8');
  assert.ok(!/crypto\.randomUUID|crypto\.subtle/.test(src), f + ' uses a secure-context-only crypto API');
  if (!f.endsWith('keys.js')) assert.ok(!/navigator\.clipboard/.test(src), f + ' uses navigator.clipboard directly: use copyText() from utils/keys.js');
}
console.log('keys: all checks passed');
