// Settings > ChirpStack: the checks of the form and the body sent to the server. Run: node test/chirpstackSettings.test.js
import assert from 'node:assert';
import { buildPayload, fetchChirpstackSettings, isHttpUrl, isUuid, lockChirpstack, saveChirpstackSettings, unlockChirpstack, validateForm, fetchLockStatus } from '../src/utils/chirpstackSettings.js';

const ID = '1b2c3d4e-0000-4000-8000-123456789abc';

assert.ok(isUuid(ID)); assert.ok(isUuid(` ${ID.toUpperCase()} `));
for (const bad of ['', 'Rak5146', '1b2c3d4e00004000800012345678', ID + 'x', null, undefined]) assert.ok(!isUuid(bad), `${bad} is not an ID`);

assert.ok(isHttpUrl('http://192.168.1.10:8090')); assert.ok(isHttpUrl(' https://cs.example.com/ '));
for (const bad of ['', 'cs.example.com', 'ftp://x', 'http://user:pw@host', 'http://', null]) assert.ok(!isHttpUrl(bad), `${bad} is not an address`);

// empty fields are fine: the value of .env is used
const empty = { apiUrl: '', tenantId: '' };
assert.deepStrictEqual(validateForm(empty), {});
assert.deepStrictEqual(validateForm({ apiUrl: 'http://10.0.0.5:8090', tenantId: ID }, 'abc.def-123'), {});
const e = validateForm({ apiUrl: '10.0.0.5', tenantId: 'Main' }, 'two words');
assert.deepStrictEqual(Object.keys(e).sort(), ['apiToken', 'apiUrl', 'tenantId']);
assert.match(e.tenantId, /not its name/);

// the body: every field trimmed; the token only when typed (an empty box keeps the saved token), or the order to remove it
assert.deepStrictEqual(buildPayload({ apiUrl: '  http://a:8090 ', tenantId: ID }), { apiUrl: 'http://a:8090', tenantId: ID });
assert.strictEqual(buildPayload(empty, '  tok ').apiToken, 'tok');
assert.ok(!('apiToken' in buildPayload(empty, '   ')) && !('clearToken' in buildPayload(empty, '', false)));
assert.strictEqual(buildPayload(empty, '', true).clearToken, true);
assert.ok(!('clearToken' in buildPayload(empty, 'new-token', true)), 'a new token replaces the old one, nothing to remove');
assert.deepStrictEqual(Object.keys(buildPayload({ ...empty, grpcUrl: 'x', deviceProfileId: ID, defaultApplicationId: ID })), ['apiUrl', 'tenantId'], 'nothing else is sent');

// the lock: the calls, and a locked answer of the server is passed on as `locked`
const sent = [];
let reply = { status: 200, body: {} };
globalThis.fetch = async (url, opts = {}) => { sent.push({ url, method: opts.method || 'GET', body: opts.body }); return { ok: reply.status < 400, status: reply.status, json: async () => reply.body }; };
reply = { status: 200, body: { required: true, separatePassword: false, minutes: 10 } };
assert.deepStrictEqual(await fetchLockStatus(), { ok: true, data: { required: true, separatePassword: false, minutes: 10 } });
assert.deepStrictEqual(sent.at(-1), { url: '/api/settings/chirpstack/lock', method: 'GET', body: undefined });
reply = { status: 401, body: { error: 'Wrong password' } };
assert.deepStrictEqual(await unlockChirpstack('nope'), { ok: false, error: 'Wrong password', locked: false });
assert.deepStrictEqual([sent.at(-1).url, sent.at(-1).method, sent.at(-1).body], ['/api/settings/chirpstack/unlock', 'POST', '{"password":"nope"}']);
reply = { status: 403, body: { error: 'The ChirpStack settings are locked. Enter the password to open them.', locked: true } };
assert.strictEqual((await fetchChirpstackSettings()).locked, true);
assert.strictEqual((await saveChirpstackSettings({ tenantId: '' })).locked, true, 'a save without the password is refused');
reply = { status: 200, body: { locked: true } };
assert.strictEqual((await lockChirpstack()).ok, true); assert.strictEqual(sent.at(-1).url, '/api/settings/chirpstack/lock');
reply = { status: 429, body: { error: 'Too many wrong passwords. Try again in 15 minutes.' } };
assert.match((await unlockChirpstack('x')).error, /Too many/);

console.log('chirpstackSettings (frontend): all checks passed');
