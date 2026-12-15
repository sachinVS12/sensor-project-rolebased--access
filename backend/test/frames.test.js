// ChirpStack LoRaWAN frames (Analysis page): node test/frames.test.js
// Uses a fake ChirpStack: the REST proxy (device list) and the gRPC-web StreamFrames call, which is what the ChirpStack
// web UI uses for its "LoRaWAN frames" tab (the REST proxy has no endpoint for it).
process.env.AUTH_DISABLED = 'true'; process.env.MQTT_HOST = 'mqtt://127.0.0.1:1883'; process.env.DATABASE_URL = 'postgresql://127.0.0.1:5432/test';   // config/env.js needs these
const assert = require('assert');
const http = require('http');
const Module = require('module');
try { require.resolve('dotenv'); } catch { const load = Module._load; Module._load = function (r, ...a) { return r === 'dotenv' ? { config() {} } : load.call(this, r, ...a); }; }   // runs without npm install
const { varint, stringField, frame, GrpcWebReader, decodeLogItem } = require('../src/services/grpcWeb.js');

const APP = '4e050c96-3a4f-4675-8a76-4d99e98252a0';
const DEV1 = '50c6c10d19c40cce', DEV2 = '0102030405060708';

// ---- protobuf encoding of api.LogItem, written independently of the decoder ----
const msgField = (field, data) => Buffer.concat([varint((field << 3) | 2), varint(data.length), data]);
const logItem = ({ id, seconds, nanos = 0, description, body, properties = {} }) => Buffer.concat([
  stringField(1, id),
  msgField(2, Buffer.concat([Buffer.from([0x08]), varint(seconds), Buffer.from([0x10]), varint(nanos)])),
  stringField(3, description),
  stringField(4, typeof body === 'string' ? body : JSON.stringify(body)),
  ...Object.entries(properties).map(([k, v]) => msgField(5, Buffer.concat([stringField(1, k), stringField(2, v)]))),
]);
const T = (iso) => Math.floor(Date.parse(iso) / 1000);
const trailers = (status, message = '') => frame(Buffer.from(`grpc-status: ${status}\r\ngrpc-message: ${encodeURIComponent(message)}\r\n`), 0x80);

const upBody = (fcnt, gw = '0016c001f137eba5') => ({
  phyPayload: { mhdr: { mType: 'UnconfirmedDataUp', major: 'LoRaWANR1' }, macPayload: { fhdr: { devAddr: '01d17bf2', fCtrl: { adr: true }, fCnt: fcnt, fOpts: [] }, fPort: 20, frmPayload: [{ bytes: 'AAAJ' }] }, mic: '01020304' },
  txInfo: { frequency: 868100000, modulation: { lora: { bandwidth: 125000, spreadingFactor: 7, codeRate: 'CR_4_5' } } },
  rxInfo: [{ gatewayId: gw, rssi: -80, snr: 12.5 }, { gatewayId: '1111111111111111', rssi: -95, snr: 2 }],
});
const item = (id, iso, fcnt, props) => logItem({ id, seconds: T(iso), nanos: 250000000, description: 'UnconfirmedDataUp', body: upBody(fcnt), properties: props || { DevAddr: '01d17bf2', DevEUI: DEV1 } });
const downItem = logItem({ id: 'd1', seconds: T('2026-11-30T10:00:05Z'), description: 'UnconfirmedDataDown', body: { phyPayload: { mhdr: { mType: 'UnconfirmedDataDown' }, macPayload: { fhdr: { devAddr: '01d17bf2', fCnt: 7 }, fPort: 1 } }, txInfo: { frequency: 869525000, modulation: { lora: { bandwidth: 125000, spreadingFactor: 9 } } }, downlinkId: 'abc', gatewayId: '0016c001f137eba5' }, properties: { DevAddr: '01d17bf2', DevEUI: DEV1 } });
const joinItem = logItem({ id: 'j1', seconds: T('2026-11-30T09:59:00Z'), description: 'JoinRequest', body: { phyPayload: { mhdr: { mType: 'JoinRequest' }, macPayload: { joinEui: '0102030405060708', devEui: DEV1, devNonce: 12 } }, rxInfo: [{ gatewayId: '0016c001f137eba5', rssi: -70, snr: 9 }] }, properties: { DevEUI: DEV1 } });

const seen = { auth: [], ctype: [], paths: [] };
let streamMode = 'open';
const chirp = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  seen.paths.push(req.method + ' ' + u.pathname);
  if (req.method === 'GET' && u.pathname === '/api/devices') {   // REST proxy: devices of an application
    res.setHeader('Content-Type', 'application/json');
    const mine = u.searchParams.get('application_id') === APP;
    return res.end(JSON.stringify({ totalCount: mine ? 2 : 0, result: mine ? [{ devEui: DEV1, name: 'node4' }, { devEui: DEV2, name: 'node5' }] : [] }));
  }
  if (req.method === 'POST' && u.pathname === '/api.InternalService/StreamDeviceFrames') {
    seen.auth.push(req.headers.authorization); seen.ctype.push(req.headers['content-type']);
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const [msg] = new GrpcWebReader().push(Buffer.concat(chunks));
      const dev = msg.data.subarray(2).toString();   // tag + length + the DevEUI string
      res.setHeader('Content-Type', 'application/grpc-web+proto');
      if (dev === '9999999999999999') { res.setHeader('grpc-status', '5'); res.setHeader('grpc-message', 'object%20does%20not%20exist'); return res.end(); }
      if (dev === '8888888888888888') return res.end(trailers(7, 'forbidden'));
      const first = DEV1 === dev
        ? Buffer.concat([frame(item('a1', '2026-11-30T10:00:00Z', 109)), frame(downItem), frame(joinItem), frame(item('a1', '2026-11-30T10:00:00Z', 109))])   // the last one repeats the first
        : frame(item('b1', '2026-11-30T10:00:09Z', 3, { DevAddr: '0a0b0c0d', DevEUI: dev }));
      res.write(first.subarray(0, 23));   // the network cuts a frame in the middle
      setTimeout(() => { res.write(first.subarray(23)); if (streamMode === 'end') res.end(trailers(0)); }, 30);
    });
    return;
  }
  res.statusCode = 404; res.end('Not Found');   // what the REST proxy answers for an unknown path
});

(async () => {
  await new Promise((r) => chirp.listen(0, '127.0.0.1', r));
  const addr = `http://127.0.0.1:${chirp.address().port}`;
  process.env.CHIRPSTACK_API_URL = addr; process.env.CHIRPSTACK_API_TOKEN = 'secret-key';
  process.env.CHIRPSTACK_GRPC_URL = addr;   // here both are the same fake server
  const { normalizeFrame, runFrameStreams, parsePhyPayload } = require('../src/services/frames.service.js');
  const cs = require('../src/services/chirpstack.service.js');

  // ---- protobuf / gRPC-web reading ----
  const li = decodeLogItem(item('x9', '2026-11-30T17:01:33Z', 5));
  assert.strictEqual(li.id, 'x9'); assert.strictEqual(li.time, '2026-11-30T17:01:33.250Z'); assert.strictEqual(li.description, 'UnconfirmedDataUp');
  assert.deepStrictEqual(li.properties, { DevAddr: '01d17bf2', DevEUI: DEV1 }); assert.strictEqual(JSON.parse(li.body).phyPayload.macPayload.fPort, 20);
  const rd = new GrpcWebReader(); const wire = Buffer.concat([frame(Buffer.from([1, 2, 3])), trailers(0)]);
  let got = []; for (const b of wire) got.push(...rd.push(Buffer.from([b])));   // one byte at a time
  assert.deepStrictEqual(got.map((g) => g.type), ['message', 'trailers']); assert.deepStrictEqual([...got[0].data], [1, 2, 3]); assert.strictEqual(got[1].status, 0);
  console.log('ok  gRPC-web framing and api.LogItem decoding');

  // ---- one log item -> frame ----
  const f = normalizeFrame(DEV1.toUpperCase(), decodeLogItem(item('a1', '2026-11-30T10:00:00Z', 109)), 'node4');
  assert.deepStrictEqual([f.direction, f.devEui, f.deviceName, f.type], ['uplink', DEV1, 'node4', 'UnconfirmedDataUp']);
  assert.deepStrictEqual(f.properties, [{ key: 'DevAddr', value: '01d17bf2' }, { key: 'DevEUI', value: DEV1 }]);
  assert.deepStrictEqual([f.devAddr, f.fCnt, f.fPort], ['01d17bf2', 109, 20]);
  assert.deepStrictEqual(f.gateways[0], { id: '0016c001f137eba5', rssi: -80, snr: 12.5 }); assert.strictEqual(f.gateways.length, 2);
  assert.deepStrictEqual([f.radio.frequency, f.radio.spreadingFactor, f.radio.bandwidth], [868100000, 7, 125000]);
  assert.strictEqual(typeof f.body, 'object');
  const d = normalizeFrame(DEV1, decodeLogItem(downItem)); assert.strictEqual(d.direction, 'downlink'); assert.strictEqual(d.gateways[0].id, '0016c001f137eba5'); assert.strictEqual(d.radio.spreadingFactor, 9);
  const j = normalizeFrame(DEV1, decodeLogItem(joinItem)); assert.strictEqual(j.type, 'JoinRequest'); assert.strictEqual(j.direction, 'uplink');
  assert.strictEqual(normalizeFrame(DEV1, decodeLogItem(item('a1', '2026-11-30T10:00:00Z', 109))).id, f.id, 'same frame, same id');
  // a body that is not JSON, and a frame without any of the optional parts, still give a row
  const odd = normalizeFrame(DEV1, { id: 'z', time: '2026-11-30T10:00:00.000Z', description: 'Proprietary', body: 'not json', properties: {} });
  assert.strictEqual(odd.type, 'Proprietary'); assert.strictEqual(odd.body, 'not json'); assert.deepStrictEqual([odd.fCnt, odd.fPort, odd.gateways.length], [null, null, 0]);
  assert.strictEqual(normalizeFrame(DEV1, null), null);
  // when the body holds the raw (base64) PHYPayload it is read as well
  const rawUp = Buffer.from([0x40, 0x04, 0x03, 0x02, 0x01, 0x80, 0x05, 0x00, 0x01, 0xaa, 0xbb, 1, 2, 3, 4]).toString('base64');
  const r = normalizeFrame(DEV1, { id: 'q', time: '2026-11-30T10:00:00.000Z', description: 'UnconfirmedDataUp', body: JSON.stringify({ phyPayload: rawUp }), properties: {} });
  assert.deepStrictEqual([r.devAddr, r.fCnt, r.fPort], ['01020304', 5, 1]);
  assert.strictEqual(parsePhyPayload(rawUp).payloadLength, 2);
  console.log('ok  log item -> frame (uplink, downlink, join, odd bodies, raw PHYPayload)');

  // ---- ChirpStack: device list (REST), frame stream (gRPC-web) ----
  assert.deepStrictEqual(await cs.listApplicationDevices(APP), [{ devEui: DEV1, name: 'node4' }, { devEui: DEV2, name: 'node5' }]);
  const items = []; streamMode = 'end';
  await cs.streamDeviceFrames(DEV1, { onMessage: (m) => items.push(m) });
  assert.strictEqual(items.length, 4, 'every item arrives, also the frame that came in two pieces');
  assert.ok(seen.auth.every((a) => a === 'Bearer secret-key')); assert.ok(seen.ctype.every((c) => c === 'application/grpc-web+proto'));
  await assert.rejects(cs.streamDeviceFrames('9999999999999999', { onMessage() {} }), (e) => e.status === 404 && e.notFound && /not found/i.test(e.message));
  await assert.rejects(cs.streamDeviceFrames('8888888888888888', { onMessage() {} }), (e) => e.status === 403 && /API key/.test(e.message));
  process.env.CHIRPSTACK_GRPC_URL = addr + '/wrong';   // e.g. the REST proxy address: HTTP 404 -> explains which setting to change
  await assert.rejects(cs.streamDeviceFrames(DEV1, { onMessage() {} }), (e) => e.status === 404 && /CHIRPSTACK_GRPC_URL/.test(e.message));
  process.env.CHIRPSTACK_GRPC_URL = 'http://127.0.0.1:1';   // nothing listens there
  await assert.rejects(cs.streamDeviceFrames(DEV1, { onMessage() {} }), (e) => /Cannot reach the ChirpStack server/.test(e.message));
  delete process.env.CHIRPSTACK_GRPC_URL;
  console.log('ok  ChirpStack: device list, gRPC-web stream (split frames, auth header), device not found, 403, wrong address');

  // ---- default gRPC address: host of the REST address, port 8080 ----
  const keep = process.env.CHIRPSTACK_API_URL;
  // (checked through the error text, the host is the only part that matters here)
  await assert.rejects(cs.streamDeviceFrames(DEV1, { onMessage() {} }), (e) => /127\.0\.0\.1:8080/.test(e.message));
  process.env.CHIRPSTACK_GRPC_URL = addr;
  console.log('ok  default address = ChirpStack host, port 8080');

  // ---- hub: all devices, duplicates dropped, abort ----
  streamMode = 'open';
  const frames = [], statuses = []; const ac = new AbortController();
  const devices = await cs.listApplicationDevices(APP);
  const run = runFrameStreams({ devices, stream: cs.streamDeviceFrames, onFrame: (x) => frames.push(x), onStatus: (s) => statuses.push(s), signal: ac.signal });
  await new Promise((r) => setTimeout(r, 300)); ac.abort(); await run;
  assert.strictEqual(frames.length, 4, 'node4: up, down, join (repeat dropped) + node5: up');
  assert.deepStrictEqual(frames.filter((x) => x.devEui === DEV1).map((x) => x.type).sort(), ['JoinRequest', 'UnconfirmedDataDown', 'UnconfirmedDataUp']);
  assert.strictEqual(frames.find((x) => x.devEui === DEV2).deviceName, 'node5');
  console.log('ok  all devices of an application, repeated frame dropped, stop on abort');

  // ---- hub: a refused device is not retried; a broken stream is retried ----
  const st = []; await runFrameStreams({ devices: [{ devEui: '8888888888888888' }], stream: cs.streamDeviceFrames, onFrame() {}, onStatus: (s) => st.push(s), signal: new AbortController().signal });
  assert.strictEqual(st[st.length - 1].state, 'failed'); assert.strictEqual(st.filter((s) => s.state === 'listening').length, 1);
  let tries = 0; const ac3 = new AbortController(); const st3 = [];
  await runFrameStreams({ devices: [{ devEui: DEV1 }], retryMs: 10, signal: ac3.signal, onFrame() {}, onStatus: (s) => st3.push(s), stream: async () => { tries++; if (tries < 3) throw new Error('boom'); ac3.abort(); } });
  assert.strictEqual(tries, 3); assert.ok(st3.some((s) => s.state === 'retrying' && s.message === 'boom'));
  console.log('ok  retry after a broken stream, no retry after 403');

  // ---- the endpoint (server-sent events): the controller is called with a small fake request / response ----
  const { streamFrames } = require('../src/controllers/analysis.controller.js');
  const { EventEmitter } = require('events');
  function call(query) {
    const res = new EventEmitter(); res.body = ''; res.headers = {}; res.json = null; res.statusCode = 0;
    res.writeHead = (code, h) => { res.headers = h; };
    res.write = (t) => { res.body += t; res.emit('wrote'); };
    res.status = (c) => { res.statusCode = c; return { json: (j) => { res.json = j; } }; };
    const done = streamFrames({ query }, res);
    const events = () => [...res.body.matchAll(/event: (.+)\ndata: (.+)\n\n/g)].map((m) => ({ event: m[1], data: JSON.parse(m[2]) }));
    const waitFor = (cond, ms = 3000) => new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('timeout, got: ' + res.body)), ms);
      const check = () => { if (cond(events())) { clearTimeout(t); resolve(events()); } };
      res.on('wrote', check); check();
    });
    return { res, done, waitFor, close: () => res.emit('close') };
  }
  const rejectedWith = async (query, code, re) => { const c = call(query); await c.done; assert.strictEqual(c.res.statusCode, code); assert.match(c.res.json.error, re); };
  await rejectedWith({}, 400, /Select an application/);
  await rejectedWith({ applicationId: 'nope' }, 400, /Invalid application/);
  await rejectedWith({ applicationId: APP, devEui: 'xyz' }, 400, /Invalid DevEUI/);

  let c = call({ applicationId: APP }); await c.done;
  assert.strictEqual(c.res.statusCode, 0, 'no error status'); assert.match(c.res.headers['Content-Type'], /text\/event-stream/);
  let ev = await c.waitFor((e) => e.filter((x) => x.event === 'frame').length >= 4);
  assert.strictEqual(ev.find((x) => x.event === 'devices').data.count, 2);
  assert.deepStrictEqual([...new Set(ev.filter((x) => x.event === 'frame').map((x) => x.data.deviceName))].sort(), ['node4', 'node5']);
  c.close();

  c = call({ applicationId: APP, devEui: DEV2.toUpperCase() }); await c.done;
  ev = await c.waitFor((e) => e.some((x) => x.event === 'frame'));
  assert.strictEqual(ev.find((x) => x.event === 'devices').data.count, 1);
  assert.deepStrictEqual(ev.filter((x) => x.event === 'frame').map((x) => x.data.devEui), [DEV2]);
  c.close(); const before = c.res.body.length; await new Promise((r) => setTimeout(r, 100)); assert.strictEqual(c.res.body.length, before, 'nothing is sent after the browser closes');

  c = call({ applicationId: '11111111-1111-1111-1111-111111111111' }); await c.done;
  ev = await c.waitFor((e) => e.some((x) => x.event === 'notice'));
  assert.strictEqual(ev.find((x) => x.event === 'notice').data.message, 'This application has no devices.'); c.close();
  chirp.closeAllConnections(); chirp.close();
  console.log('ok  /api/analysis/frames: validation, application stream, single device, empty application');
  console.log('frames.test.js: all checks passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
