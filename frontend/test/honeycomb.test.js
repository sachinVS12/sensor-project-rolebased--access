// Honeycomb layout of the theme tiles. Run: node test/honeycomb.test.js
import assert from 'node:assert';
import { honeycombColumns, honeycombRows } from '../src/utils/honeycomb.js';

const twelve = Array.from({ length: 12 }, (_, i) => i);
assert.deepStrictEqual(honeycombRows(twelve, 5).map((r) => r.length), [5, 4, 3]);
assert.deepStrictEqual(honeycombRows(twelve, 4).map((r) => r.length), [4, 3, 4, 1]);
assert.deepStrictEqual(honeycombRows(twelve, 1).map((r) => r.length), Array(12).fill(1));   // a phone: one tile per row
assert.deepStrictEqual(honeycombRows([], 4), []);
for (const n of [1, 2, 3, 4, 5, 6, 12, 20]) assert.deepStrictEqual(honeycombRows(twelve, n).flat(), twelve, `every tile appears once, in order (n=${n})`);

assert.strictEqual(honeycombColumns(1008, 190, 8), 5);
assert.strictEqual(honeycombColumns(190, 190, 8), 1);
assert.strictEqual(honeycombColumns(100, 190, 8), 1);   // narrower than one tile: still one
assert.strictEqual(honeycombColumns(388, 190, 8), 2);   // exactly two tiles and a gap

console.log('honeycomb: all checks passed');
