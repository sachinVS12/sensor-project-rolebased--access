const chirpstack = require("../services/chirpstack.service");

// Network > Tenants: the tenants of ChirpStack (the top level that owns applications, device profiles and gateways).
//   GET /api/tenants   POST /api/tenants   GET / PUT / DELETE /api/tenants/:id
// The tenant the dashboard works with is chosen on the Topology page (Settings > Tenant Keys holds the keys), not here.
const notEnabled = (res) =>
  res.status(400).json({ error: "ChirpStack sync is off. Set the ChirpStack address in backend/.env, save a tenant in Settings > Tenant Keys and choose it on the Topology page." });

// ChirpStack answers "Unauthenticated" (code 16, empty message) both for a wrong key and for a right key that is not allowed to do this.
// Tenants can only be listed, created, changed and deleted with an ADMIN API key; a key that belongs to one tenant is refused.
const ADMIN_KEY_HINT =
  "ChirpStack refused the request. Tenants can only be listed, created, edited and deleted with an admin API key (in ChirpStack: Network Server > API keys), not with a key that belongs to one tenant. If the key works for applications and devices, create an admin key, save it in Settings > Tenant Keys and choose it on the Topology page.";

const sendError = (res, err, fallback) => {
  let status = 502;
  if (err.status === 400) status = 400;
  else if (err.status === 401 || err.status === 403) status = 403;
  else if (err.notFound) status = 404;
  else if (err.alreadyExists) status = 409;
  let message = err.message || fallback;
  if (err.alreadyExists) message = "A tenant with this name already exists in ChirpStack";
  else if (status === 403) message = ADMIN_KEY_HINT;
  res.status(status).json({ error: `ChirpStack: ${message}` });
};

const MAX_COUNT = 1000000;
const count = (raw, label) => {
  if (raw === undefined || raw === null || raw === "") return { value: 0 };
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > MAX_COUNT) return { error: `${label} must be a whole number from 0 to ${MAX_COUNT} (0 = unlimited)` };
  return { value: n };
};

// DevAddr prefix of ChirpStack: 8 hex characters, a slash and the prefix length (1-32), e.g. 0000ff00/24
const DEVADDR_PREFIX = /^[0-9a-f]{8}\/([1-9]|[12][0-9]|3[0-2])$/;
const MAX_TAGS = 50;
const MAX_PREFIXES = 20;

// tags: { key: value }. A key must be there, once.
function parseTags(raw) {
  if (raw === undefined || raw === null) return { value: {} };
  if (typeof raw !== "object" || Array.isArray(raw)) return { error: "Tags must be a list of key and value pairs" };
  const entries = Object.entries(raw);
  if (entries.length > MAX_TAGS) return { error: `At most ${MAX_TAGS} tags` };
  const out = {};
  for (const [k, v] of entries) {
    const key = String(k).trim();
    const value = String(v ?? "").trim();
    if (!key) return { error: "Every tag needs a key" };
    if (key.length > 100) return { error: `Tag key "${key.slice(0, 20)}..." must be 100 characters or fewer` };
    if (value.length > 200) return { error: `The value of tag "${key}" must be 200 characters or fewer` };
    if (Object.prototype.hasOwnProperty.call(out, key)) return { error: `Tag "${key}" is there twice` };
    out[key] = value;
  }
  return { value: out };
}

function parsePrefixes(raw) {
  if (raw === undefined || raw === null) return { value: [] };
  if (!Array.isArray(raw)) return { error: "DevAddr prefixes must be a list" };
  if (raw.length > MAX_PREFIXES) return { error: `At most ${MAX_PREFIXES} DevAddr prefixes` };
  const out = [];
  for (const item of raw) {
    const p = String(item ?? "").trim().toLowerCase();
    if (!DEVADDR_PREFIX.test(p)) return { error: `DevAddr prefix "${String(item).slice(0, 30)}" must look like 0000ff00/24 (8 hex characters, a slash and a length from 1 to 32)` };
    if (out.includes(p)) return { error: `DevAddr prefix ${p} is there twice` };
    out.push(p);
  }
  return { value: out };
}

// Checks the form body (create and edit)
//   -> { error } or { name, description, canHaveGateways, privateGatewaysUp, privateGatewaysDown, maxDeviceCount, maxGatewayCount, tags, devAddrPrefixes }
// The switches are off unless sent as true, like in ChirpStack.
function parseBody(b = {}) {
  const name = String(b.name || "").trim();
  const description = String(b.description || "").trim();
  if (!name) return { error: "Name is required" };
  if (name.length > 100) return { error: "Name must be 100 characters or fewer" };
  if (description.length > 500) return { error: "Description must be 500 characters or fewer" };
  const devices = count(b.maxDeviceCount, "Max devices");
  if (devices.error) return { error: devices.error };
  const gateways = count(b.maxGatewayCount, "Max gateways");
  if (gateways.error) return { error: gateways.error };
  const tags = parseTags(b.tags);
  if (tags.error) return { error: tags.error };
  const prefixes = parsePrefixes(b.devAddrPrefixes);
  if (prefixes.error) return { error: prefixes.error };
  return {
    name,
    description,
    canHaveGateways: b.canHaveGateways === true,
    privateGatewaysUp: b.privateGatewaysUp === true,
    privateGatewaysDown: b.privateGatewaysDown === true,
    maxDeviceCount: devices.value,
    maxGatewayCount: gateways.value,
    tags: tags.value,
    devAddrPrefixes: prefixes.value,
  };
}

// Settings > Tenant Keys keeps a name per saved tenant: it follows a rename made here, and the keys of a deleted tenant (which
// ChirpStack removed with it, so they can never work again) are removed. Loaded on use; a database problem never fails the ChirpStack change.
async function followSavedKeys(tenantId, change) {
  try {
    const TenantCredential = require("../models/TenantCredential");
    if (change.name !== undefined) return await TenantCredential.renameTenant(tenantId, change.name);
    if (change.deleted) return await TenantCredential.removeByTenantId(tenantId);
  } catch (err) {
    console.error("⚠️  Saved tenant keys could not follow the ChirpStack change:", err.message);
  }
  return 0;
}

const sameId = (a, b) => String(a || "").toLowerCase() === String(b || "").toLowerCase();

const getTenants = async (req, res) => {
  if (!chirpstack.isEnabled()) return notEnabled(res);
  try {
    const rows = await chirpstack.listTenants();
    if (chirpstack.isStaleResult && chirpstack.isStaleResult(rows)) res.set("X-Stale", "1");   // from memory, refreshing: ask again in a moment
    res.json(rows);
  } catch (err) {
    console.error("❌ ChirpStack tenant list error:", err.message);
    sendError(res, err, "Failed to load tenants");
  }
};

const getTenant = async (req, res) => {
  if (!chirpstack.isEnabled()) return notEnabled(res);
  try {
    const t = await chirpstack.findTenant(req.params.id);
    if (!t) return res.status(404).json({ error: "Tenant not found in ChirpStack" });
    res.json({
      id: t.id,
      name: t.name || "",
      description: t.description || "",
      canHaveGateways: !!t.canHaveGateways,
      privateGatewaysUp: !!t.privateGatewaysUp,
      privateGatewaysDown: !!t.privateGatewaysDown,
      maxDeviceCount: Number(t.maxDeviceCount) || 0,
      maxGatewayCount: Number(t.maxGatewayCount) || 0,
      tags: t.tags && typeof t.tags === "object" ? t.tags : {},
      devAddrPrefixes: Array.isArray(t.devAddrPrefixes) ? t.devAddrPrefixes : [],
    });
  } catch (err) {
    console.error("❌ ChirpStack tenant read error:", err.message);
    sendError(res, err, "Failed to load tenant");
  }
};

const createTenant = async (req, res) => {
  if (!chirpstack.isEnabled()) return notEnabled(res);
  const parsed = parseBody(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  try {
    const r = await chirpstack.createTenant(parsed);
    console.log(`✅ Tenant created in ChirpStack: ${parsed.name} (${r.id})`);
    res.status(201).json({ message: "Tenant created successfully", id: r.id, name: parsed.name });
  } catch (err) {
    console.error("❌ ChirpStack tenant create error:", err.message);
    sendError(res, err, "Failed to create tenant");
  }
};

const updateTenant = async (req, res) => {
  if (!chirpstack.isEnabled()) return notEnabled(res);
  const parsed = parseBody(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  try {
    await chirpstack.updateTenant(req.params.id, parsed);
    const renamed = await followSavedKeys(req.params.id.toLowerCase(), { name: parsed.name });
    console.log(`✅ Tenant updated in ChirpStack: ${parsed.name} (${req.params.id})`);
    res.json({ message: "Tenant updated successfully", id: req.params.id, name: parsed.name, savedKeysRenamed: renamed || 0 });
  } catch (err) {
    console.error("❌ ChirpStack tenant update error:", err.message);
    sendError(res, err, "Failed to update tenant");
  }
};

// ChirpStack deletes everything inside the tenant too, so the tenant the dashboard is working with can never be deleted from here.
const deleteTenant = async (req, res) => {
  if (!chirpstack.isEnabled()) return notEnabled(res);
  const id = req.params.id;
  try {
    let inUse = "";
    try {
      inUse = await chirpstack.tenantInUse();
    } catch {
      /* the tenant in use is unknown (ChirpStack error): the delete below reports the real problem */
    }
    if (inUse && sameId(inUse, id)) {
      return res.status(409).json({ error: "This tenant is in use by the dashboard. Choose another tenant on the Topology page first, then delete it." });
    }
    await chirpstack.deleteTenant(id);
    const removedKeys = await followSavedKeys(id.toLowerCase(), { deleted: true });
    console.log(`🗑️  Tenant deleted from ChirpStack: ${id}`);
    res.json({ message: "Tenant deleted successfully", savedKeysRemoved: removedKeys || 0 });
  } catch (err) {
    console.error("❌ ChirpStack tenant delete error:", err.message);
    sendError(res, err, "Failed to delete tenant");
  }
};

module.exports = { getTenants, getTenant, createTenant, updateTenant, deleteTenant, parseBody, DEVADDR_PREFIX, ADMIN_KEY_HINT };
