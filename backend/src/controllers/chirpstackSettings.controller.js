const settings = require("../services/chirpstackSettings");
const chirpstack = require("../services/chirpstack.service");

// Settings > ChirpStack
//   GET  /api/settings/chirpstack        what is saved, what .env provides, whether the sync is on (the token is never sent)
//   PUT  /api/settings/chirpstack        save (applies at once, no restart)
//   POST /api/settings/chirpstack/test   try a connection (with what is typed in the form, or with what is saved)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// "" = nothing typed (the .env value is used); otherwise an http(s) address without a trailing slash
function cleanUrl(raw, label) {
  const v = String(raw).trim();
  if (!v) return { value: "" };
  if (v.length > 300) return { error: `${label} is too long` };
  let u;
  try {
    u = new URL(v);
  } catch {
    return { error: `${label} must be an address like http://192.168.1.10:8090` };
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return { error: `${label} must start with http:// or https://` };
  if (u.username || u.password) return { error: `${label} must not contain a user name or password` };
  return { value: v.replace(/\/+$/, "") };
}

function cleanTenant(raw) {
  const v = String(raw).trim().toLowerCase();
  if (!v) return { value: "" };
  if (!UUID.test(v)) return { error: "Tenant ID must be the ID (like 1b2c3d4e-0000-0000-0000-123456789abc), not the name" };
  return { value: v };
}

// Checks a form body. Fields that are missing stay as they are. -> { patch } or { error }
function parseBody(b = {}) {
  const patch = {};
  if (b.apiUrl !== undefined) {
    const r = cleanUrl(b.apiUrl, "ChirpStack REST API address");
    if (r.error) return { error: r.error };
    patch.apiUrl = r.value;
  }
  if (b.tenantId !== undefined) {
    const r = cleanTenant(b.tenantId);
    if (r.error) return { error: r.error };
    patch.tenantId = r.value;
  }
  if (b.apiToken !== undefined && String(b.apiToken).trim() !== "") {
    const t = String(b.apiToken).trim();
    if (t.length > 4096) return { error: "The API token is too long" };
    if (/[\s\u0000-\u001f]/.test(t)) return { error: "The API token must not contain spaces or line breaks" };
    patch.apiToken = t;
  }
  if (b.clearToken === true) patch.clearToken = true;
  return { patch };
}

const getSettings = async (req, res, next) => {
  try {
    res.json(settings.status());
  } catch (err) {
    next(err);
  }
};

const saveSettings = async (req, res, next) => {
  const { patch, error } = parseBody(req.body);
  if (error) return res.status(400).json({ error });
  try {
    res.json(await settings.save(patch));
  } catch (err) {
    next(err);
  }
};

const testSettings = async (req, res, next) => {
  const { patch, error } = parseBody(req.body);
  if (error) return res.status(400).json({ error });
  try {
    const now = settings.get();
    const result = await chirpstack.testConnection({
      apiUrl: patch.apiUrl || now.apiUrl,
      apiToken: patch.apiToken || now.apiToken,
      tenantId: patch.tenantId !== undefined ? patch.tenantId : now.tenantId,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
};

module.exports = { getSettings, saveSettings, testSettings, parseBody };
