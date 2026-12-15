// Settings > Tenant Keys in the browser: the form checks, the body sent and the calls. Run: node test/tenantCredentials.test.js
import assert from 'node:assert';
import { BASE, REVEAL_SECONDS, activateCredential, buildCredentialPayload, createCredential, deleteCredential, describeValidation, fetchToken, listCredentials, revalidateCredential, updateCredential, validateCredentialForm, validateToken } from '../src/utils/tenantCredentials.js';

const ID = '1b2c3d4e-0000-4000-8000-123456789abc';
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJrZXkifQ.c2lnbmF0dXJl';
const ok = { tenantName: 'Factory', tenantId: ID, apiToken: TOKEN };

// ── the form
assert.deepStrictEqual(validateCredentialForm(ok), {});
assert.deepStrictEqual(Object.keys(validateCredentialForm({ tenantName: '  ', tenantId: 'Main', apiToken: '' })).sort(), ['apiToken', 'tenantId', 'tenantName']);
assert.match(validateCredentialForm({ ...ok, tenantId: 'Main factory' }).tenantId, /not the name/);
assert.match(validateCredentialForm({ ...ok, tenantName: 'x'.repeat(101) }).tenantName, /too long/);
assert.match(validateCredentialForm({ ...ok, apiToken: 'two words and more text here' }).apiToken, /spaces/);
assert.match(validateCredentialForm({ ...ok, apiToken: 'short' }).apiToken, /unusual length/);
assert.deepStrictEqual(validateCredentialForm({ ...ok, apiToken: `Bearer ${TOKEN}` }), {}, 'a pasted "Bearer " prefix is fine');
// editing: an empty token keeps the saved one
assert.deepStrictEqual(validateCredentialForm({ ...ok, apiToken: '' }, { editing: true }), {});
assert.ok(validateCredentialForm({ ...ok, apiToken: '' }).apiToken, 'a new entry needs a token');

// ── the body: trimmed, Tenant ID in lower case, the token only when typed
assert.deepStrictEqual(buildCredentialPayload({ tenantName: ' Factory ', tenantId: ` ${ID.toUpperCase()} `, apiToken: ` ${TOKEN} ` }), { tenantName: 'Factory', tenantId: ID, apiToken: TOKEN });
assert.ok(!('apiToken' in buildCredentialPayload({ ...ok, apiToken: '   ' })), 'an empty box never sends an empty token');

// ── the status text
const now = Date.parse('2026-12-10T12:00:00Z');
assert.deepStrictEqual(describeValidation({}, now), { text: 'Not checked yet', tone: 'muted' });
assert.deepStrictEqual(describeValidation({ lastValidatedAt: '2026-12-10T11:55:00Z', lastValidationOk: true }, now), { text: 'Valid (5 min ago)', tone: 'good' });
assert.deepStrictEqual(describeValidation({ lastValidatedAt: '2026-12-08T12:00:00Z', lastValidationOk: false }, now), { text: 'Rejected by ChirpStack (2 d ago)', tone: 'bad' });
assert.ok(REVEAL_SECONDS > 0 && REVEAL_SECONDS <= 60, 'a shown token hides itself soon');

// ── the calls (a fake fetch)
const sent = [];
let answer = { status: 200, body: {} };
globalThis.fetch = async (url, init) => { sent.push({ url, init }); return { ok: answer.status < 400, status: answer.status, json: async () => answer.body }; };
await listCredentials(); await validateToken(ok); await createCredential(ok); await updateCredential('abc', ok); await revalidateCredential('abc'); await fetchToken('abc'); await deleteCredential('abc'); await activateCredential('abc');
assert.deepStrictEqual(sent.map((c) => `${c.init.method} ${c.url.replace(BASE, '')}`), ['GET ', 'POST /validate', 'POST ', 'PUT /abc', 'POST /abc/validate', 'GET /abc/token', 'DELETE /abc', 'POST /abc/activate']);
assert.strictEqual(sent.at(-1).init.body, undefined, 'Activate sends no token: the server uses the saved one');
assert.ok(sent.every((c) => c.init.cache === 'no-store'), 'nothing is cached by the browser');
assert.deepStrictEqual(JSON.parse(sent[2].init.body), ok);
answer = { status: 403, body: { error: 'locked', locked: true } };
assert.deepStrictEqual(await fetchToken('abc'), { ok: false, status: 403, error: 'locked', locked: true, kind: undefined });
answer = { status: 422, body: { error: 'ChirpStack rejected this API token', kind: 'rejected' } };
assert.strictEqual((await createCredential(ok)).kind, 'rejected');
globalThis.fetch = async () => { throw new Error('offline'); };
assert.deepStrictEqual(await listCredentials(), { ok: false, error: 'Could not reach the server.' });

// the token is never put in browser storage
import { readFileSync } from 'node:fs';
for (const f of ['../src/utils/tenantCredentials.js', '../src/components/settings/TenantCredentialsTab.jsx', '../src/components/settings/UnlockGate.jsx']) {
    assert.ok(!/localStorage|sessionStorage|indexedDB/.test(readFileSync(new URL(f, import.meta.url), 'utf8')), `${f} must not use browser storage`);
}
console.log('tenant credentials (browser): all checks passed');
