const Manager = require("../models/Manager");
const Company = require("../models/Company");
const { hashPassword } = require("../services/auth.service");
const accounts = require("../services/accounts");
const { isUniqueViolation } = require("../db/helpers");
const { FEATURES, ACTIONS, ASSIGN_ACCESS, cleanScopes } = require("../utils/managerScopes");

// Managers page.
//   GET /api/managers/scopes   the features and actions the gear icon of a row lets you choose from
//   GET /api/managers   POST /api/managers   GET / PUT / DELETE /api/managers/:id
//   body: { fullName, email, password, companyId, assignAccess, featureScopes }
// The password is saved only as a scrypt hash and is never sent back. On edit an empty password keeps the old one,
// and featureScopes is optional (left out = unchanged).
const MAX_NAME = 100;
const MAX_EMAIL = 200;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 200;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_TAKEN = "A manager with this email already exists";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// the manager as the page shows it: no password hash
const view = (m) => {
  const { passwordHash, ...rest } = m;   // eslint-disable-line no-unused-vars
  return { ...rest, featureScopes: m.featureScopes || {} };
};

// Checks the form body. -> { error, field? } or the clean fields
function parseBody(b = {}, { creating }) {
  const fullName = String(b.fullName ?? "").trim();
  const email = String(b.email ?? "").trim().toLowerCase();
  const password = b.password === undefined || b.password === null ? "" : String(b.password);
  const companyId = String(b.companyId ?? "").trim().toLowerCase();
  const assignAccess = b.assignAccess === undefined ? "all" : String(b.assignAccess);

  if (!fullName) return { error: "Full name is required", field: "fullName" };
  if (fullName.length > MAX_NAME) return { error: `Full name must be ${MAX_NAME} characters or fewer`, field: "fullName" };
  if (!email) return { error: "Email address is required", field: "email" };
  if (email.length > MAX_EMAIL || !EMAIL.test(email)) return { error: "Enter a valid email address", field: "email" };
  if (creating && !password) return { error: "Password is required", field: "password" };
  if (password && password.length < MIN_PASSWORD) return { error: `Password must be at least ${MIN_PASSWORD} characters`, field: "password" };
  if (password.length > MAX_PASSWORD) return { error: `Password must be ${MAX_PASSWORD} characters or fewer`, field: "password" };
  if (!UUID.test(companyId)) return { error: "Select a company", field: "companyId" };
  if (!ASSIGN_ACCESS.includes(assignAccess)) return { error: "Choose a valid page permission", field: "assignAccess" };

  const out = { fullName, email, password, companyId, assignAccess };
  if (b.featureScopes !== undefined) {
    const cleaned = cleanScopes(b.featureScopes);
    if (cleaned.error) return { error: cleaned.error, field: "featureScopes" };
    out.featureScopes = cleaned.scopes;
  }
  return out;
}

const getScopes = (req, res) => res.json({ features: FEATURES, actions: ACTIONS, assignAccess: ASSIGN_ACCESS });

const getManagers = async (req, res) => {
  try {
    res.json((await Manager.list()).map(view));
  } catch (err) {
    console.error("❌ Error fetching managers:", err.message);
    res.status(500).json({ error: "Failed to fetch managers" });
  }
};

const getManager = async (req, res) => {
  try {
    const manager = await Manager.findById(req.params.id);
    if (!manager) return res.status(404).json({ error: "Manager not found" });
    res.json(view(manager));
  } catch (err) {
    console.error("❌ Error fetching manager:", err.message);
    res.status(500).json({ error: "Failed to fetch manager" });
  }
};

// the row as the list shows it (with the company name), read again after a save
const shown = async (id) => (await Manager.list()).map(view).find((m) => m._id === id);

const createManager = async (req, res) => {
  try {
    const body = parseBody(req.body, { creating: true });
    if (body.error) return res.status(400).json({ error: body.error, field: body.field });

    if (!(await Company.findById(body.companyId))) return res.status(400).json({ error: "Select one of the existing companies", field: "companyId" });
    if (await Manager.findByEmail(body.email)) return res.status(409).json({ error: EMAIL_TAKEN, field: "email" });

    const manager = await Manager.create({
      fullName: body.fullName,
      email: body.email,
      passwordHash: hashPassword(body.password),
      companyId: body.companyId,
      assignAccess: body.assignAccess,
      featureScopes: body.featureScopes || {},
    });
    console.log(`✅ Manager created: ${manager.email}`);
    res.status(201).json((await shown(manager._id)) || view(manager));
  } catch (err) {
    if (isUniqueViolation(err)) return res.status(409).json({ error: EMAIL_TAKEN, field: "email" });
    console.error("❌ Error creating manager:", err.message);
    res.status(500).json({ error: "Failed to create manager" });
  }
};

const updateManager = async (req, res) => {
  try {
    const body = parseBody(req.body, { creating: false });
    if (body.error) return res.status(400).json({ error: body.error, field: body.field });

    const existing = await Manager.findById(req.params.id);
    if (!existing) return res.status(404).json({ error: "Manager not found" });
    if (!(await Company.findById(body.companyId))) return res.status(400).json({ error: "Select one of the existing companies", field: "companyId" });
    if (await Manager.findByEmail(body.email, req.params.id)) return res.status(409).json({ error: EMAIL_TAKEN, field: "email" });

    const fields = { fullName: body.fullName, email: body.email, companyId: body.companyId, assignAccess: body.assignAccess };
    if (body.password) fields.passwordHash = hashPassword(body.password);
    if (body.featureScopes !== undefined) fields.featureScopes = body.featureScopes;
    const manager = await Manager.update(req.params.id, fields);
    accounts.forget("manager", req.params.id);   // a changed password / e-mail ends that person's open sessions at once
    if (!manager) return res.status(404).json({ error: "Manager not found" });
    console.log(`✅ Manager updated: ${manager.email}`);
    res.json((await shown(manager._id)) || view(manager));
  } catch (err) {
    if (isUniqueViolation(err)) return res.status(409).json({ error: EMAIL_TAKEN, field: "email" });
    console.error("❌ Error updating manager:", err.message);
    res.status(500).json({ error: "Failed to update manager" });
  }
};

const deleteManager = async (req, res) => {
  try {
    const deleted = await Manager.remove(req.params.id);
    accounts.forget("manager", req.params.id);
    if (!deleted) return res.status(404).json({ error: "Manager not found" });
    console.log(`✅ Manager deleted: ${req.params.id}`);
    res.json({ message: "Manager deleted successfully" });
  } catch (err) {
    console.error("❌ Error deleting manager:", err.message);
    res.status(500).json({ error: "Failed to delete manager" });
  }
};

module.exports = { getScopes, getManagers, getManager, createManager, updateManager, deleteManager, parseBody };
