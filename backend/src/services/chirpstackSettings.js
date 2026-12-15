const crypto = require("crypto");
const env = require("../config/env");

// The ChirpStack connection, from two places:
//   1. what was saved in Settings > ChirpStack (database)    <- wins when a field is filled in
//   2. backend/.env (CHIRPSTACK_API_URL, CHIRPSTACK_API_TOKEN, CHIRPSTACK_TENANT_ID)
// The default device profile and the gRPC address (Analysis page) are .env only: get() passes them on from there.
// get() answers at once from memory (the ChirpStack service asks on every call), so a saved change is used by the next request,
// no restart needed. The model is loaded only when it is needed, so this file works without a database in tests.
const KEY = "chirpstack";
const FIELDS = ["apiUrl", "tenantId"];

const model = () => require("../models/ChirpstackSettings");

let saved = { apiUrl: "", apiToken: "", tenantId: "", tokenUnreadable: false, updatedAt: null };
const listeners = [];
const onChange = (fn) => { listeners.push(fn); };
const notify = () => { for (const fn of listeners) { try { fn(); } catch (err) { console.error("❌ ChirpStack settings listener:", err.message); } } };

// ── the API token is sealed with AES-256-GCM; the key comes from SETTINGS_SECRET, else AUTH_SECRET ──
function secretKey() {
  const s = (process.env.SETTINGS_SECRET || env.AUTH_SECRET || "").trim();
  return s ? crypto.createHash("sha256").update(`sensors-settings:${s}`).digest() : null;
}
const canEncrypt = () => !!secretKey();

function seal(text) {
  const key = secretKey();
  if (!key) return `plain:${text}`; // no secret configured: the UI warns about it
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return ["enc", "v1", iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(":");
}

// -> { value, ok } ; ok = false when it cannot be read (the secret changed): the token then has to be entered again
function unseal(s) {
  if (!s) return { value: "", ok: true };
  if (s.startsWith("plain:")) return { value: s.slice(6), ok: true };
  const p = s.split(":");
  const key = secretKey();
  if (p.length !== 5 || p[0] !== "enc" || p[1] !== "v1" || !key) return { value: "", ok: false };
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(p[2], "base64"));
    d.setAuthTag(Buffer.from(p[3], "base64"));
    return { value: Buffer.concat([d.update(Buffer.from(p[4], "base64")), d.final()]).toString("utf8"), ok: true };
  } catch {
    return { value: "", ok: false };
  }
}

// the .env side (read on every call: the config module is loaded once, GRPC is read live from the environment)
const envValues = () => ({
  apiUrl: String(env.CHIRPSTACK_API_URL || "").trim(),
  apiToken: String(env.CHIRPSTACK_API_TOKEN || "").trim(),
  tenantId: String(env.CHIRPSTACK_TENANT_ID || "").trim(),
  deviceProfileId: String(env.CHIRPSTACK_DEVICE_PROFILE_ID || "").trim(),
  grpcUrl: String(process.env.CHIRPSTACK_GRPC_URL || "").trim(),
});

// What the ChirpStack service uses right now: a saved value wins, an empty one falls back to .env
function get() {
  const e = envValues();
  const pick = (k) => saved[k] || e[k] || "";
  return {
    apiUrl: pick("apiUrl").replace(/\/+$/, ""),
    apiToken: pick("apiToken"),
    tenantId: pick("tenantId"),
    deviceProfileId: e.deviceProfileId,
    grpcUrl: e.grpcUrl.replace(/\/+$/, ""),
  };
}

// what the settings screen shows (the token itself never leaves the server)
function status() {
  const e = envValues();
  const eff = get();
  return {
    values: { apiUrl: saved.apiUrl, tenantId: saved.tenantId },
    env: { apiUrl: e.apiUrl, tenantId: e.tenantId, tokenSet: !!e.apiToken },
    token: {
      set: !!eff.apiToken,
      source: saved.apiToken ? "ui" : e.apiToken ? "env" : "none",
      hint: eff.apiToken.length >= 12 ? `…${eff.apiToken.slice(-4)}` : "",
      unreadable: saved.tokenUnreadable,
    },
    encrypted: canEncrypt(),
    enabled: !!(eff.apiUrl && eff.apiToken),
    updatedAt: saved.updatedAt,
  };
}

function apply(doc) {
  const t = unseal(doc && doc.apiTokenSealed);
  saved = {
    apiUrl: (doc && doc.apiUrl) || "",
    apiToken: t.value,
    tenantId: (doc && doc.tenantId) || "",
    tokenUnreadable: !t.ok,
    updatedAt: doc && doc.updatedAt ? new Date(doc.updatedAt).toISOString() : null,
  };
}

// at start-up (after the database is connected)
async function load() {
  const doc = await model().findByKey(KEY);
  const before = JSON.stringify(get());
  apply(doc);
  if (JSON.stringify(get()) !== before) notify();
}

// patch: any of FIELDS (a string, "" = back to .env), apiToken (a new token), clearToken (true = remove the saved token)
async function save(patch = {}) {
  const set = {};
  for (const f of FIELDS) if (patch[f] !== undefined) set[f] = patch[f];
  if (patch.clearToken) set.apiTokenSealed = "";
  else if (patch.apiToken) set.apiTokenSealed = seal(patch.apiToken);
  const doc = await model().save(KEY, set);
  apply(doc);
  notify();
  return status();
}

module.exports = { get, status, load, save, onChange, FIELDS, seal, unseal, canEncrypt };
