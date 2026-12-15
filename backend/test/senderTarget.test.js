// The test publisher finds its device dynamically (no DEVICE_EUI / APPLICATION_ID in .env). Run: node test/senderTarget.test.js
const assert = require('assert');
const { parseArgs, resolveTarget } = require('../src/utils/senderTarget');

const EUI = '50c6c10d19c40cce';
const APP = '1b2c3d4e-0000-4000-8000-123456789abc';

// ── command line
assert.deepStrictEqual(parseArgs([]), { mode: 'chunk', chunkBytes: 213, device: '', application: '' });
assert.deepStrictEqual(parseArgs(['rak', '--device', EUI.toUpperCase(), '--application', APP]), { mode: 'rak', chunkBytes: 213, device: EUI, application: APP });
assert.deepStrictEqual(parseArgs([`--device=${EUI}`, 'batch']), { mode: 'batch', chunkBytes: 213, device: EUI, application: '' }, 'flags can come anywhere, also as --name=value');
assert.strictEqual(parseArgs(['packed', '120']).chunkBytes, 120);
for (const [argv, re] of [
  [['nonsense'], /Unknown mode/], [['chunk', '--device'], /needs a value/], [['chunk', '--device', '--application', APP], /needs a value/],
  [['chunk', '--device', 'abc'], /16 hex/], [['chunk', '--application', 'Rak5146'], /UUID/], [['chunk', '-x'], /Unknown option/],
  [['chunk', '120'], /Unexpected argument/], [['packed', '1', '2'], /Unexpected argument/],
]) { const r = parseArgs(argv); assert.ok(r.error && re.test(r.error), `${argv.join(' ')} -> ${r.error}`); }

// ── which device
const nodes = [
  { deviceName: 'mohan', devEui: EUI, applicationId: APP },
  { deviceName: 'second', devEui: '0011223344556677', applicationId: '2b2c3d4e-0000-4000-8000-123456789abc' },
  { deviceName: 'broken', devEui: '', applicationId: APP },   // a record without a DevEUI is ignored
];
// --device finds it, and its own application is used
assert.deepStrictEqual(resolveTarget(nodes, { device: '0011223344556677' }).target, { devEui: '0011223344556677', applicationId: '2b2c3d4e-0000-4000-8000-123456789abc', deviceName: 'second' });
// --application overrides the registered one
assert.strictEqual(resolveTarget(nodes, { device: EUI, application: '3b2c3d4e-0000-4000-8000-123456789abc' }).target.applicationId, '3b2c3d4e-0000-4000-8000-123456789abc');
// everything given: no registered device needed
assert.deepStrictEqual(resolveTarget([], { device: EUI, application: APP }).target, { devEui: EUI, applicationId: APP, deviceName: 'test-device' });
// a device that is not registered, without an application
assert.match(resolveTarget(nodes, { device: 'ffffffffffffffff' }).error, /not registered/);
// no choice given: one device = that one, several = the user picks, none = a clear message
assert.strictEqual(resolveTarget([nodes[0]], {}).target.devEui, EUI);
assert.deepStrictEqual(resolveTarget(nodes, {}).choices.map((n) => n.deviceName), ['mohan', 'second']);
assert.match(resolveTarget([], {}).error, /No device is registered/);
assert.match(resolveTarget(null, {}).error, /No device is registered/);

console.log('senderTarget: all checks passed');
