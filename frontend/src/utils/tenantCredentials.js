// Settings > Tenant Keys: the calls to /api/settings/tenant-credentials and the checks of the form (the server checks again).
// The saved tokens live only on the server, encrypted. The browser gets a token only when Show or Copy is pressed, keeps it in memory
// for a short time and never writes it to any browser storage.
import { isUuid } from './chirpstackSettings.js';

export const BASE = '/api/settings/tenant-credentials';
export const REVEAL_SECONDS = 30;   // a shown token hides itself after this

// -> { fieldName: message }. `editing`: the token may stay empty (the saved one is kept)
export function validateCredentialForm(form, { editing = false } = {}) {
    const errors = {};
    const name = String(form.tenantName || '').trim();
    const token = String(form.apiToken || '').trim().replace(/^bearer\s+/i, '');
    if (!name) errors.tenantName = 'Enter the Tenant Name';
    else if (name.length > 100) errors.tenantName = 'The Tenant Name is too long (100 characters at most)';
    if (!isUuid(form.tenantId)) errors.tenantId = 'Enter the Tenant ID from ChirpStack (a UUID), not the name';
    if (!token) { if (!editing) errors.apiToken = 'Enter the API Token'; }
    else if (/\s/.test(token)) errors.apiToken = 'The token must not contain spaces or line breaks';
    else if (token.length < 16 || token.length > 4096) errors.apiToken = 'The token has an unusual length. Copy the whole key from ChirpStack';
    return errors;
}

// The body sent to the server. An empty token box (when editing) is left out: the server keeps the saved token.
export function buildCredentialPayload(form) {
    const body = { tenantName: String(form.tenantName || '').trim(), tenantId: String(form.tenantId || '').trim().toLowerCase() };
    const token = String(form.apiToken || '').trim();
    if (token) body.apiToken = token;
    return body;
}

// a friendly "Checked 5 minutes ago" for the table
export function describeValidation(row, now = Date.now()) {
    if (!row.lastValidatedAt) return { text: 'Not checked yet', tone: 'muted' };
    const secs = Math.max(0, Math.round((now - new Date(row.lastValidatedAt).getTime()) / 1000));
    const ago = secs < 60 ? 'just now' : secs < 3600 ? `${Math.floor(secs / 60)} min ago` : secs < 86400 ? `${Math.floor(secs / 3600)} h ago` : `${Math.floor(secs / 86400)} d ago`;
    return row.lastValidationOk === false ? { text: `Rejected by ChirpStack (${ago})`, tone: 'bad' } : { text: `Valid (${ago})`, tone: 'good' };
}

async function call(method, url, body) {
    try {
        const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return { ok: false, status: res.status, error: data.error || 'The request failed.', locked: data.locked === true, kind: data.kind };
        return { ok: true, data };
    } catch {
        return { ok: false, error: 'Could not reach the server.' };
    }
}

export const listCredentials = () => call('GET', BASE);
export const validateToken = (body) => call('POST', `${BASE}/validate`, body);
export const createCredential = (body) => call('POST', BASE, body);
export const updateCredential = (id, body) => call('PUT', `${BASE}/${id}`, body);
export const revalidateCredential = (id) => call('POST', `${BASE}/${id}/validate`);
// make a saved tenant the active one: the server makes its saved Tenant ID and API token the ChirpStack connection
export const activateCredential = (id) => call('POST', `${BASE}/${id}/activate`);
export const fetchToken = (id) => call('GET', `${BASE}/${id}/token`);
export const deleteCredential = (id) => call('DELETE', `${BASE}/${id}`);
