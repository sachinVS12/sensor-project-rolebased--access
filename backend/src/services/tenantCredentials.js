const crypto = require("crypto");
const credentialCrypto = require("./credentialCrypto");

// Business rules of Settings > Tenant Keys: check the input, check the token against ChirpStack, keep it encrypted in PostgreSQL.
// The controller only translates the results into HTTP answers. Models and ChirpStack are loaded on use, so this file is testable alone.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const model = () => require("../models/TenantCredential");
const chirpstack = () => require("./chirpstack.service");

class CredentialError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.name = "CredentialError";
    this.status = status;
    Object.assign(this, extra);
  }
}

// ── input ──
function cleanName(raw) {
  const v = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (!v) throw new CredentialError(400, "Enter the Tenant Name");
  if (v.length > 100) throw new CredentialError(400, "The Tenant Name is too long (100 characters at most)");
  if (/[\u0000-\u001f\u007f]/.test(v)) throw new CredentialError(400, "The Tenant Name must not contain control characters");
  return v;
}
function cleanTenantId(raw) {
  const v = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!UUID.test(v)) throw new CredentialError(400, "Tenant ID must be the ID from ChirpStack (like 1b2c3d4e-0000-4000-8000-123456789abc), not the name");
  return v;
}
function cleanToken(raw) {
  let v = typeof raw === "string" ? raw.trim() : "";
  v = v.replace(/^bearer\s+/i, "");
  if (!v) throw new CredentialError(400, "Enter the API Token");
  if (v.length < 16 || v.length > 4096) throw new CredentialError(400, "The API Token has an unusual length. Copy the whole key from ChirpStack");
  if (!/^[\x21-\x7e]+$/.test(v)) throw new CredentialError(400, "The API Token must not contain spaces, line breaks or special characters");
  return v;
}

// ChirpStack API keys are signed tokens (JWT); the "sub" of an API key token is the ID of the key. Read only after ChirpStack accepted
// the token, so it is the real key ID. "" when the token has another shape.
function apiKeyIdOf(token) {
  try {
    const part = String(token).split(".")[1];
    const claims = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
    const id = claims && claims.typ === "key" && typeof claims.sub === "string" ? claims.sub : "";
    return UUID.test(id.toLowerCase()) ? id.toLowerCase() : "";
  } catch {
    return "";
  }
}

// what the browser may see of a saved credential: never the token, not even encrypted
const publicView = (row) => (row ? {
  _id: row._id, tenantName: row.tenantName, tenantId: row.tenantId, apiKeyId: row.apiKeyId || "", createdBy: row.createdBy || "",
  lastValidatedAt: row.lastValidatedAt || null, lastValidationOk: row.lastValidationOk === null || row.lastValidationOk === undefined ? null : !!row.lastValidationOk,
  createdAt: row.createdAt, updatedAt: row.updatedAt,
} : null);

const isUnique = (err) => !!err && err.code === "23505";

// ── ChirpStack ──
// -> { tenantName, applicationCount, apiKeyId }; throws CredentialError when ChirpStack does not accept the token
async function checkWithChirpstack(tenantId, apiToken) {
  const r = await chirpstack().validateTenantKey({ tenantId, apiToken });
  if (!r.ok) {
    const status = r.kind === "unreachable" ? 502 : r.kind === "no-address" ? 400 : 422;
    throw new CredentialError(status, r.error, { kind: r.kind });
  }
  return { tenantName: r.tenantName, applicationCount: r.applicationCount, apiKeyId: apiKeyIdOf(apiToken) };
}

// ── operations ──
const list = async () => (await model().list()).map(publicView);

// validate a token typed in the form (nothing is saved)
async function validateNew(body) {
  const tenantId = cleanTenantId(body.tenantId);
  const apiToken = cleanToken(body.apiToken);
  const r = await checkWithChirpstack(tenantId, apiToken);
  return { valid: true, tenantId, tenantName: r.tenantName, applicationCount: r.applicationCount, apiKeyId: r.apiKeyId };
}

async function create(body, username) {
  const tenantName = cleanName(body.tenantName);
  const tenantId = cleanTenantId(body.tenantId);
  const apiToken = cleanToken(body.apiToken);
  credentialCrypto.loadKey();                                   // no key: refuse before talking to ChirpStack
  if (await model().findByTenantId(tenantId)) throw new CredentialError(409, "This Tenant ID is already saved. Edit the saved entry instead");
  const checked = await checkWithChirpstack(tenantId, apiToken);   // a token ChirpStack refuses is never stored
  const id = crypto.randomUUID();
  try {
    const row = await model().create({
      id, tenantName, tenantId, apiKeyId: checked.apiKeyId, apiTokenEnc: credentialCrypto.encrypt(apiToken, id),
      createdBy: username || "", lastValidatedAt: new Date(), lastValidationOk: true,
    });
    return publicView(row);
  } catch (err) {
    if (isUnique(err)) throw new CredentialError(409, "This Tenant ID is already saved. Edit the saved entry instead");
    throw err;
  }
}

// A new token (apiToken given) or a new Tenant ID makes the token be checked again before anything changes.
async function update(id, body) {
  const row = await model().findById(id);
  if (!row) throw new CredentialError(404, "Saved credential not found");
  const tenantName = cleanName(body.tenantName);
  const tenantId = cleanTenantId(body.tenantId);
  const newToken = typeof body.apiToken === "string" && body.apiToken.trim() !== "" ? cleanToken(body.apiToken) : null;
  const fields = { tenantName };

  if (tenantId !== row.tenantId) {
    const other = await model().findByTenantId(tenantId);
    if (other && other._id !== row._id) throw new CredentialError(409, "This Tenant ID is already saved in another entry");
  }
  if (newToken || tenantId !== row.tenantId) {
    // the token to check: the new one, or the saved one (the Tenant ID changed, so it may not belong to the new tenant)
    const token = newToken || credentialCrypto.decrypt(row.apiTokenEnc, row._id);
    const checked = await checkWithChirpstack(tenantId, token);
    fields.tenantId = tenantId;
    fields.apiKeyId = checked.apiKeyId;
    fields.lastValidatedAt = new Date();
    fields.lastValidationOk = true;
    if (newToken) fields.apiTokenEnc = credentialCrypto.encrypt(newToken, row._id);
  }
  try {
    return publicView(await model().update(row._id, fields));
  } catch (err) {
    if (isUnique(err)) throw new CredentialError(409, "This Tenant ID is already saved in another entry");
    throw err;
  }
}

// check a SAVED token again (it may have been revoked in ChirpStack)
async function revalidate(id) {
  const row = await model().findById(id);
  if (!row) throw new CredentialError(404, "Saved credential not found");
  const token = credentialCrypto.decrypt(row.apiTokenEnc, row._id);
  const r = await chirpstack().validateTenantKey({ tenantId: row.tenantId, apiToken: token });
  if (r.kind === "unreachable" || r.kind === "no-address") throw new CredentialError(r.kind === "unreachable" ? 502 : 400, r.error, { kind: r.kind });
  const saved = await model().markValidation(row._id, r.ok);   // "rejected" is a result worth keeping; "unreachable" is not
  return { valid: !!r.ok, error: r.ok ? "" : r.error, credential: publicView(saved) };
}

// the plain token, for Show / Copy. Only called after login + unlock; the controller limits how often.
async function reveal(id) {
  const row = await model().findById(id);
  if (!row) throw new CredentialError(404, "Saved credential not found");
  return { apiToken: credentialCrypto.decrypt(row.apiTokenEnc, row._id), tenantName: row.tenantName };
}

// Makes a saved tenant the active one: its Tenant ID and its API token (decrypted here, on the server) become the values of
// Settings > ChirpStack, exactly as if they were typed there. The REST address stays as it is. The token is checked with ChirpStack
// FIRST, so a revoked key never replaces a working connection. The token never goes to the browser.
// Loaded on use like the others (chirpstackSettings needs the database only when it saves).
const csSettings = () => require("./chirpstackSettings");
async function activate(id) {
  const row = await model().findById(id);
  if (!row) throw new CredentialError(404, "Saved credential not found");
  const token = credentialCrypto.decrypt(row.apiTokenEnc, row._id);
  const r = await chirpstack().validateTenantKey({ tenantId: row.tenantId, apiToken: token });
  if (r.kind === "unreachable" || r.kind === "no-address") throw new CredentialError(r.kind === "unreachable" ? 502 : 400, r.error, { kind: r.kind });
  await model().markValidation(row._id, r.ok);
  if (!r.ok) throw new CredentialError(422, `${row.tenantName} was not activated. ${r.error}`, { kind: r.kind });
  await csSettings().save({ tenantId: row.tenantId, apiToken: token });   // applies at once (caches are reset by the settings listener)
  return { activated: true, tenantId: row.tenantId, tenantName: row.tenantName };
}

async function remove(id) {
  const row = await model().remove(id);
  if (!row) throw new CredentialError(404, "Saved credential not found");
  return publicView(row);
}

// how often the plain token may be fetched: `max` per `windowMs` for one user (stops a stolen session from emptying the table quickly)
function createRevealLimiter({ max = 30, windowMs = 5 * 60 * 1000 } = {}) {
  const hits = new Map();
  return {
    take(user, now = Date.now()) {
      let h = hits.get(user);
      if (!h || h.resetAt <= now) { h = { count: 0, resetAt: now + windowMs }; hits.set(user, h); }
      h.count++;
      return h.count > max ? Math.max(1, Math.ceil((h.resetAt - now) / 1000)) : 0;   // seconds to wait, 0 = allowed
    },
  };
}

module.exports = { list, validateNew, create, update, revalidate, reveal, activate, remove, CredentialError, apiKeyIdOf, publicView, createRevealLimiter, cleanName, cleanTenantId, cleanToken };
