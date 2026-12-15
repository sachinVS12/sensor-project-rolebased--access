const { query } = require("../config/db");
const { toDoc, toDocs, defineTable } = require("../db/helpers");

// Companies of the Companies page (table companies): a name and the network (ChirpStack tenant ID) allocated to it.
// networkName is the tenant name at the time the company was saved (the controller shows the current name when it knows it).
const table = defineTable("companies", {
  columns: ["companyName", "networkId", "networkName"],
  timestamps: true,
});

module.exports = {
  ...table,
  // every company, oldest first
  list: async () => toDocs(await query("SELECT * FROM companies ORDER BY created_at, id")),
  findById: table.findById,
  // a company with this name (any upper / lower case); excludeId skips the company that is being edited
  findByName: async (name, excludeId = null) =>
    toDoc((await query(
      "SELECT * FROM companies WHERE lower(company_name) = lower($1) AND ($2::uuid IS NULL OR id <> $2::uuid) LIMIT 1",
      [name, excludeId],
    )).rows[0]),
  // the company that has this network (tenant ID); excludeId skips the company that is being edited
  findByNetworkId: async (networkId, excludeId = null) =>
    toDoc((await query(
      "SELECT * FROM companies WHERE lower(network_id) = lower($1) AND ($2::uuid IS NULL OR id <> $2::uuid) LIMIT 1",
      [networkId, excludeId],
    )).rows[0]),
  create: (fields) => table.insert(fields),
  update: (id, fields) => table.update(id, fields),
  remove: (id) => table.removeById(id),
};
