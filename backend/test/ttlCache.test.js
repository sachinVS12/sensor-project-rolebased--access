// Shared short-lived answers: node test/ttlCache.test.js
const assert = require('assert');
const { createTtlCache } = require('../src/utils/ttlCache');

(async () => {
  let t = 1000; let calls = 0;
  const shared = createTtlCache(5000, { now: () => t });
  const load = async () => { calls++; return { n: calls }; };

  // one query for many callers, also when they arrive while it is still running
  const [a, b, c] = await Promise.all([shared('k', load), shared('k', load), shared('k', load)]);
  assert.strictEqual(calls, 1); assert.deepStrictEqual([a.n, b.n, c.n], [1, 1, 1]);
  // fresh for 5 s, then asked again
  t += 4999; assert.strictEqual((await shared('k', load)).n, 1); assert.strictEqual(calls, 1);
  t += 2; assert.strictEqual((await shared('k', load)).n, 2); assert.strictEqual(calls, 2);
  // other keys are separate
  assert.strictEqual((await shared('other', load)).n, 3);
  // errors are not kept: the next call tries again, and everyone waiting gets the error
  const bad = createTtlCache(5000, { now: () => t }); let tries = 0;
  const failing = async () => { tries++; if (tries === 1) throw new Error('db down'); return 'ok'; };
  await assert.rejects(Promise.all([bad('x', failing), bad('x', failing)]), /db down/);
  assert.strictEqual(await bad('x', failing), 'ok');
  // the table of answers stays small
  const small = createTtlCache(5000, { now: () => t, max: 3 });
  for (let i = 0; i < 20; i++) await small('k' + i, async () => i);
  assert.strictEqual(await small('k19', async () => 'new'), 19);   // newest still shared
  console.log('ttlCache: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
