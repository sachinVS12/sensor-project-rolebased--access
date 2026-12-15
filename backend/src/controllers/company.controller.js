const Company = require("../models/Company");
const tenantCredentials = require("../services/tenantCredentials");
const { isUniqueViolation } = require("../db/helpers");

// Companies page: a company name and the network allocated to it.
//   GET /api/companies   POST /api/companies   GET / PUT / DELETE /api/companies/:id
//   body: { companyName, networkId }
// A "network" is a ChirpStack tenant saved in Settings > Tenant Keys (the same list as GET /api/network/saved-tenants).
// A network (tenant ID) can be allocated to ONE company only: a second company with the same tenant ID is refused with 409 { error, field: "networkId" }.
// The browser sends only the tenant ID; the name is looked up here, so a name can never be made up by the client.
const MAX_NAME = 100;
const lower = (v) => String(v || "").trim().toLowerCase();
const NAME_TAKEN = "A company with this name already exists";
const networkTaken = (other) => `This tenant ID is already assigned to another company${other && other.companyName ? ` (${other.companyName})` : ""}`;
// the answer for a duplicate that PostgreSQL itself caught (a race between two saves): the name or the network
const duplicateAnswer = (err) => (err.constraint === "companies_network_id_unique_idx"
  ? { error: networkTaken(), field: "networkId" }
  : { error: NAME_TAKEN, field: "companyName" });

// the saved tenants as [{ id, name }] (an unreadable table counts as an empty list, like /api/network/saved-tenants)
async function savedNetworks() {
  try {
    const rows = await tenantCredentials.list();
    return rows.map((r) => ({ id: lower(r.tenantId), name: r.tenantName || "" })).filter((r) => r.id);
  } catch (err) {
    console.error("❌ Saved networks could not be read:", err.message);
    return [];
  }
}

// the company as the page shows it: networkName is the current name of the tenant when it is still saved
const view = (company, networks) => {
  const found = networks.find((n) => n.id === lower(company.networkId));
  return { ...company, networkName: (found && found.name) || company.networkName || "", networkSaved: !!found };
};

// Checks the form body. -> { error } or { companyName, networkId }
function parseBody(b = {}) {
  const companyName = String(b.companyName ?? "").trim();
  const networkId = lower(b.networkId);
  if (!companyName) return { error: "Company name is required" };
  if (companyName.length > MAX_NAME) return { error: `Company name must be ${MAX_NAME} characters or fewer` };
  if (!networkId) return { error: "Select a network" };
  return { companyName, networkId };
}

const getCompanies = async (req, res) => {
  try {
    const [rows, networks] = await Promise.all([Company.list(), savedNetworks()]);
    res.json(rows.map((c) => view(c, networks)));
  } catch (err) {
    console.error("❌ Error fetching companies:", err.message);
    res.status(500).json({ error: "Failed to fetch companies" });
  }
};

const getCompany = async (req, res) => {
  try {
    const company = await Company.findById(req.params.id);
    if (!company) return res.status(404).json({ error: "Company not found" });
    res.json(view(company, await savedNetworks()));
  } catch (err) {
    console.error("❌ Error fetching company:", err.message);
    res.status(500).json({ error: "Failed to fetch company" });
  }
};

const createCompany = async (req, res) => {
  try {
    const body = parseBody(req.body);
    if (body.error) return res.status(400).json({ error: body.error });

    const networks = await savedNetworks();
    const network = networks.find((n) => n.id === body.networkId);
    if (!network) return res.status(400).json({ error: "Select one of the saved networks (Settings > Tenant Keys)" });

    if (await Company.findByName(body.companyName)) return res.status(409).json({ error: NAME_TAKEN, field: "companyName" });
    const taken = await Company.findByNetworkId(network.id);
    if (taken) return res.status(409).json({ error: networkTaken(taken), field: "networkId" });

    const company = await Company.create({ companyName: body.companyName, networkId: network.id, networkName: network.name });
    console.log(`✅ Company created: ${company.companyName}`);
    res.status(201).json(view(company, networks));
  } catch (err) {
    if (isUniqueViolation(err)) return res.status(409).json(duplicateAnswer(err));
    console.error("❌ Error creating company:", err.message);
    res.status(500).json({ error: "Failed to create company" });
  }
};

const updateCompany = async (req, res) => {
  try {
    const body = parseBody(req.body);
    if (body.error) return res.status(400).json({ error: body.error });

    const existing = await Company.findById(req.params.id);
    if (!existing) return res.status(404).json({ error: "Company not found" });

    const networks = await savedNetworks();
    const network = networks.find((n) => n.id === body.networkId);
    // a company may keep a network that is no longer saved; choosing a different one needs a saved network
    if (!network && body.networkId !== lower(existing.networkId)) {
      return res.status(400).json({ error: "Select one of the saved networks (Settings > Tenant Keys)" });
    }

    if (await Company.findByName(body.companyName, req.params.id)) return res.status(409).json({ error: NAME_TAKEN, field: "companyName" });
    const taken = await Company.findByNetworkId(body.networkId, req.params.id);
    if (taken) return res.status(409).json({ error: networkTaken(taken), field: "networkId" });

    const company = await Company.update(req.params.id, {
      companyName: body.companyName,
      networkId: body.networkId,
      networkName: network ? network.name : existing.networkName,
    });
    if (!company) return res.status(404).json({ error: "Company not found" });
    console.log(`✅ Company updated: ${company.companyName}`);
    res.json(view(company, networks));
  } catch (err) {
    if (isUniqueViolation(err)) return res.status(409).json(duplicateAnswer(err));
    console.error("❌ Error updating company:", err.message);
    res.status(500).json({ error: "Failed to update company" });
  }
};

const deleteCompany = async (req, res) => {
  try {
    const deleted = await Company.remove(req.params.id);
    if (!deleted) return res.status(404).json({ error: "Company not found" });
    console.log(`✅ Company deleted: ${req.params.id}`);
    res.json({ message: "Company deleted successfully" });
  } catch (err) {
    console.error("❌ Error deleting company:", err.message);
    res.status(500).json({ error: "Failed to delete company" });
  }
};

module.exports = { getCompanies, getCompany, createCompany, updateCompany, deleteCompany, parseBody };
