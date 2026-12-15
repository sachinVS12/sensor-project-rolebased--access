const svc = require("../services/tenantCredentials");
const { CredentialKeyError } = require("../services/credentialCrypto");

// Settings > Tenant Keys. Mounted at /api/settings/tenant-credentials, so every route needs
//   1. the login session (like every /api route), and
//   2. the unlocked Settings tab (routes/tenantCredentials.routes.js: the password was typed in the last minutes).
//   GET    /                  the saved tenants (never with a token)
//   POST   /validate          check a token typed in the form, saves nothing
//   POST   /                  check the token with ChirpStack, encrypt it, save it
//   PUT    /:id               change name / Tenant ID / token (a new token or a new Tenant ID is checked again)
//   POST   /:id/validate      check the saved token again
//   POST   /:id/activate      make this tenant the active one (its Tenant ID + token become the ChirpStack settings)
//   GET    /:id/token         the plain token (Show / Copy), no-store, limited per user
//   DELETE /:id
const limiter = svc.createRevealLimiter();
const who = (req) => (req.user && req.user.username) || "";

function send(res, err, fallback) {
  if (err instanceof svc.CredentialError) return res.status(err.status).json({ error: err.message, kind: err.kind });
  if (err instanceof CredentialKeyError) return res.status(503).json({ error: err.message, kind: "no-key" });
  console.error(`❌ ${fallback}:`, err.message);
  // a decrypt failure is explained to the admin, other errors are not (no internals to the browser)
  if (/cannot be decrypted|unknown format/.test(err.message)) return res.status(409).json({ error: err.message, kind: "unreadable" });
  return res.status(500).json({ error: fallback });
}
const wrap = (fallback, fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    send(res, err, fallback);
  }
};

const body = (req) => (req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {});

exports.list = wrap("Failed to load the saved tenants", async (req, res) => res.json(await svc.list()));

exports.validate = wrap("Failed to validate the token", async (req, res) => res.json(await svc.validateNew(body(req))));

exports.create = wrap("Failed to save the tenant", async (req, res) => {
  const saved = await svc.create(body(req), who(req));
  console.log(`🔐 Tenant credential saved: ${saved.tenantName} (${saved.tenantId}) by ${who(req) || "unknown"}`);
  res.status(201).json(saved);
});

exports.update = wrap("Failed to update the tenant", async (req, res) => {
  const saved = await svc.update(req.params.id, body(req));
  console.log(`🔐 Tenant credential updated: ${saved.tenantName} (${saved.tenantId}) by ${who(req) || "unknown"}`);
  res.json(saved);
});

exports.revalidate = wrap("Failed to validate the saved token", async (req, res) => res.json(await svc.revalidate(req.params.id)));

exports.reveal = wrap("Failed to read the token", async (req, res) => {
  const wait = limiter.take(who(req) || req.ip || "anon");
  if (wait) {
    res.setHeader("Retry-After", String(wait));
    return res.status(429).json({ error: `Too many token requests. Try again in ${wait} seconds.` });
  }
  const r = await svc.reveal(req.params.id);
  res.setHeader("Cache-Control", "no-store");   // a token must never sit in a browser or proxy cache
  console.log(`🔑 Tenant API token shown: ${r.tenantName} by ${who(req) || "unknown"}`);   // who and what, never the token
  res.json({ apiToken: r.apiToken });
});

exports.activate = wrap("Failed to activate the tenant", async (req, res) => {
  const r = await svc.activate(req.params.id);
  console.log(`✅ Tenant activated: ${r.tenantName} (${r.tenantId}) by ${who(req) || "unknown"}`);   // who and what, never the token
  res.json(r);
});

exports.remove = wrap("Failed to delete the tenant", async (req, res) => {
  const gone = await svc.remove(req.params.id);
  console.log(`🗑️  Tenant credential deleted: ${gone.tenantName} (${gone.tenantId}) by ${who(req) || "unknown"}`);
  res.json({ message: "Deleted" });
});
