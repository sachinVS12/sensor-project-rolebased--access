const User = require("../models/User");
const Company = require("../models/Company");
const { hashPassword } = require("../services/auth.service");
const accounts = require("../services/accounts");
const { isUniqueViolation } = require("../db/helpers");

// Users page.
//   GET /api/users   POST /api/users   GET / PUT / DELETE /api/users/:id
//   body: { fullName, email, password, companyId, managerIds, addressLabel, address }
// The password is saved only as a scrypt hash and is never sent back. On edit an empty password keeps the old one.
// managerIds = the managers (Managers page) the user reports to; each of them must belong to the user's company.
const MAX_NAME = 100;
const MAX_EMAIL = 200;
const MAX_LABEL = 100;
const MAX_ADDRESS = 300;
const MAX_MANAGERS = 50;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 200;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_TAKEN = "A user with this email already exists";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// the user as the page shows it: no password hash, the managers as a list and as ids
const view = (u) => {
  const { passwordHash, ...rest } = u;   // eslint-disable-line no-unused-vars
  const managers = Array.isArray(u.managers) ? u.managers : [];
  return { ...rest, managers, managerIds: managers.map((m) => m._id) };
};

// Checks the form body. -> { error, field } or the clean fields
function parseBody(b = {}, { creating }) {
  const fullName = String(b.fullName ?? "").trim();
  const email = String(b.email ?? "").trim().toLowerCase();
  const password = b.password === undefined || b.password === null ? "" : String(b.password);
  const companyId = String(b.companyId ?? "").trim().toLowerCase();
  const addressLabel = String(b.addressLabel ?? "").trim();
  const address = String(b.address ?? "").trim();
  const rawManagers = b.managerIds === undefined || b.managerIds === null ? [] : b.managerIds;

  if (!fullName) return { error: "Full name is required", field: "fullName" };
  if (fullName.length > MAX_NAME) return { error: `Full name must be ${MAX_NAME} characters or fewer`, field: "fullName" };
  if (!email) return { error: "Email address is required", field: "email" };
  if (email.length > MAX_EMAIL || !EMAIL.test(email)) return { error: "Enter a valid email address", field: "email" };
  if (creating && !password) return { error: "Password is required", field: "password" };
  if (password && password.length < MIN_PASSWORD) return { error: `Password must be at least ${MIN_PASSWORD} characters`, field: "password" };
  if (password.length > MAX_PASSWORD) return { error: `Password must be ${MAX_PASSWORD} characters or fewer`, field: "password" };
  if (!UUID.test(companyId)) return { error: "Select a company", field: "companyId" };
  if (!Array.isArray(rawManagers) || rawManagers.length > MAX_MANAGERS) return { error: "Managers are not valid", field: "managerIds" };
  const managerIds = [...new Set(rawManagers.map((id) => String(id).trim().toLowerCase()))];
  if (managerIds.some((id) => !UUID.test(id))) return { error: "Managers are not valid", field: "managerIds" };
  if (!addressLabel) return { error: "Address label is required", field: "addressLabel" };
  if (addressLabel.length > MAX_LABEL) return { error: `Address label must be ${MAX_LABEL} characters or fewer`, field: "addressLabel" };
  if (!address) return { error: "Address is required", field: "address" };
  if (address.length > MAX_ADDRESS) return { error: `Address must be ${MAX_ADDRESS} characters or fewer`, field: "address" };

  return { fullName, email, password, companyId, managerIds, addressLabel, address };
}

// the company must exist and every chosen manager must exist and belong to it. -> an error answer or null
async function checkRelations(body) {
  if (!(await Company.findById(body.companyId))) return { error: "Select one of the existing companies", field: "companyId" };
  if (body.managerIds.length) {
    const found = await User.managersByIds(body.managerIds);
    if (found.length !== body.managerIds.length) return { error: "Select managers from the list", field: "managerIds" };
    if (found.some((m) => String(m.companyId || "").toLowerCase() !== body.companyId)) {
      return { error: "A manager must belong to the same company as the user", field: "managerIds" };
    }
  }
  return null;
}

const getUsers = async (req, res) => {
  try {
    res.json((await User.list()).map(view));
  } catch (err) {
    console.error("❌ Error fetching users:", err.message);
    res.status(500).json({ error: "Failed to fetch users" });
  }
};

// the row as the list shows it (company name and managers), read again after a save
const shown = async (id) => (await User.list()).map(view).find((u) => u._id === id);

const getUser = async (req, res) => {
  try {
    const user = await shown(req.params.id);
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json(user);
  } catch (err) {
    console.error("❌ Error fetching user:", err.message);
    res.status(500).json({ error: "Failed to fetch user" });
  }
};

const createUser = async (req, res) => {
  try {
    const body = parseBody(req.body, { creating: true });
    if (body.error) return res.status(400).json({ error: body.error, field: body.field });
    const problem = await checkRelations(body);
    if (problem) return res.status(400).json(problem);
    if (await User.findByEmail(body.email)) return res.status(409).json({ error: EMAIL_TAKEN, field: "email" });

    const user = await User.create({
      fullName: body.fullName,
      email: body.email,
      passwordHash: hashPassword(body.password),
      companyId: body.companyId,
      addressLabel: body.addressLabel,
      address: body.address,
    }, body.managerIds);
    console.log(`✅ User created: ${user.email}`);
    res.status(201).json((await shown(user._id)) || view(user));
  } catch (err) {
    if (isUniqueViolation(err)) return res.status(409).json({ error: EMAIL_TAKEN, field: "email" });
    console.error("❌ Error creating user:", err.message);
    res.status(500).json({ error: "Failed to create user" });
  }
};

const updateUser = async (req, res) => {
  try {
    const body = parseBody(req.body, { creating: false });
    if (body.error) return res.status(400).json({ error: body.error, field: body.field });

    if (!(await User.findById(req.params.id))) return res.status(404).json({ error: "User not found" });
    const problem = await checkRelations(body);
    if (problem) return res.status(400).json(problem);
    if (await User.findByEmail(body.email, req.params.id)) return res.status(409).json({ error: EMAIL_TAKEN, field: "email" });

    const fields = { fullName: body.fullName, email: body.email, companyId: body.companyId, addressLabel: body.addressLabel, address: body.address };
    if (body.password) fields.passwordHash = hashPassword(body.password);
    const user = await User.update(req.params.id, fields, body.managerIds);
    accounts.forget("user", req.params.id);   // a changed password / e-mail ends that person's open sessions at once
    if (!user) return res.status(404).json({ error: "User not found" });
    console.log(`✅ User updated: ${user.email}`);
    res.json((await shown(user._id)) || view(user));
  } catch (err) {
    if (isUniqueViolation(err)) return res.status(409).json({ error: EMAIL_TAKEN, field: "email" });
    console.error("❌ Error updating user:", err.message);
    res.status(500).json({ error: "Failed to update user" });
  }
};

const deleteUser = async (req, res) => {
  try {
    const deleted = await User.remove(req.params.id);
    accounts.forget("user", req.params.id);
    if (!deleted) return res.status(404).json({ error: "User not found" });
    console.log(`✅ User deleted: ${req.params.id}`);
    res.json({ message: "User deleted successfully" });
  } catch (err) {
    console.error("❌ Error deleting user:", err.message);
    res.status(500).json({ error: "Failed to delete user" });
  }
};

module.exports = { getUsers, getUser, createUser, updateUser, deleteUser, parseBody };
