// The Settings lock (the admin password in front of Tenant Keys and tenant activation) and the calls to /api/settings/chirpstack.
export const FIELD_KEYS = ['apiUrl', 'tenantId'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v) => UUID.test(String(v || '').trim());

export function isHttpUrl(v) {
    try {
        const u = new URL(String(v || '').trim());
        return (u.protocol === 'http:' || u.protocol === 'https:') && !u.username && !u.password;
    } catch {
        return false;
    }
}

// -> { fieldName: message } ; empty fields are fine (the value of .env is used)
export function validateForm(form, token = '') {
    const errors = {};
    const t = String(token || '').trim();
    if (form.apiUrl.trim() && !isHttpUrl(form.apiUrl)) errors.apiUrl = 'Enter an address like http://192.168.1.10:8090';
    if (form.tenantId.trim() && !isUuid(form.tenantId)) errors.tenantId = 'Enter the Tenant ID (a UUID), not its name';
    if (t && /\s/.test(t)) errors.apiToken = 'The token must not contain spaces or line breaks';
    return errors;
}

// The body sent to the server. The token is only sent when something was typed (an empty box keeps the saved token).
export function buildPayload(form, token = '', clearToken = false) {
    const body = {};
    for (const k of FIELD_KEYS) body[k] = String(form[k] || '').trim();
    const t = String(token || '').trim();
    if (t) body.apiToken = t;
    else if (clearToken) body.clearToken = true;
    return body;
}

async function call(method, url, body) {
    try {
        const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
        const data = await res.json().catch(() => ({}));
        // locked: the password was not typed yet, or the few minutes are over (the server answers 403 with locked: true)
        if (!res.ok) return { ok: false, error: data.error || 'The request failed.', locked: data.locked === true };
        return { ok: true, data };
    } catch {
        return { ok: false, error: 'Could not reach the server.' };
    }
}

// the lock of the tab: { required, separatePassword, minutes }, then the password opens it for a few minutes
export const fetchLockStatus = () => call('GET', '/api/settings/chirpstack/lock');
export const unlockChirpstack = (password) => call('POST', '/api/settings/chirpstack/unlock', { password });
export const lockChirpstack = () => call('POST', '/api/settings/chirpstack/lock');

export const fetchChirpstackSettings = () => call('GET', '/api/settings/chirpstack');
export const saveChirpstackSettings = (body) => call('PUT', '/api/settings/chirpstack', body);
// -> { ok: true, data: { ok, message | error } }
export const testChirpstackConnection = (body) => call('POST', '/api/settings/chirpstack/test', body);
