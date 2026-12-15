// Feed data / downlinks / uplinks follow a device when its DevEUI is edited. Run: node test/deviceRefs.test.js
const Module = require('module'); const assert = require('assert');

const calls = [];
const model = (name) => ({
  moveDevice: async (...args) => { calls.push([name, 'moveDevice', ...args]); return 2; },   // how many rows moved
});
const stubs = { '../models/FeedData': model('FeedData'), '../models/Downlink': model('Downlink'), '../models/SensorData': model('SensorData') };
const orig = Module._load;
Module._load = function (req, ...rest) { return stubs[req] || orig.call(this, req, ...rest); };
const { followDeviceEdit } = require('../src/services/deviceRefs.js');

(async () => {
  // DevEUI changed: all three tables move (FeedData.moveDevice clears leftovers of the new DevEUI first: unique DevEUI + port)
  let moved = await followDeviceEdit({ oldEui: 'aaaaaaaaaaaaaaaa', newEui: 'bbbbbbbbbbbbbbbb', deviceName: 'n' });
  assert.deepStrictEqual(moved, { feedData: 2, downlinks: 2, sensorData: 2 });
  assert.deepStrictEqual(calls.map((c) => c.slice(0, 2).join(':')), ['FeedData:moveDevice', 'Downlink:moveDevice', 'SensorData:moveDevice']);
  assert.deepStrictEqual(calls[0].slice(2), ['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb', 'n']);
  assert.deepStrictEqual(calls[1].slice(2), ['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb', 'n']);
  assert.deepStrictEqual(calls[2].slice(2), ['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb']);   // uplinks keep the name they were saved with

  // same DevEUI (only the name changed): just the name copy of the feed data is refreshed
  calls.length = 0;
  moved = await followDeviceEdit({ oldEui: 'aaaaaaaaaaaaaaaa', newEui: 'AAAAAAAAAAAAAAAA', deviceName: 'n2' });
  assert.deepStrictEqual(calls.map((c) => c[0] + ':' + c[1]), ['FeedData:moveDevice']);
  assert.deepStrictEqual(moved, { feedData: 2, downlinks: 0, sensorData: 0 });

  // nothing to do without both ids
  calls.length = 0;
  assert.deepStrictEqual(await followDeviceEdit({ oldEui: '', newEui: 'x', deviceName: 'n' }), { feedData: 0, downlinks: 0, sensorData: 0 });
  assert.strictEqual(calls.length, 0);
  console.log('deviceRefs: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
