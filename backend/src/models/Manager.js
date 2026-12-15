const { query } = require("../config/db");
const { toDoc, toDocs, defineTable } = require("../db/helpers");

// Managers of the Managers page (table managers): a person with a name, an e-mail, a password (stored only as a scrypt hash),
// the company they look after, what they may open on the Assign page and the feature scopes (feature -> [actions]).
const table = defineTable("managers", {
  columns: ["fullName", "email", "passwordHash", "companyId", "assignAccess", "featureScopes"],
  json: ["featureScopes"],
  timestamps: true,
});

module.exports = {
  ...table,
  // every manager, oldest first, with the name of the company (companyName is null when the company was deleted)
  list: async () => toDocs(await query(
    `SELECT m.*, c.company_name
       FROM managers m LEFT JOIN companies c ON c.id = m.company_id
      ORDER BY m.created_at, m.id`,
  )),
  findById: table.findById,
  // the manager with this e-mail (any upper / lower case); excludeId skips the manager that is being edited
  findByEmail: async (email, excludeId = null) =>
    toDoc((await query(
      "SELECT * FROM managers WHERE lower(email) = lower($1) AND ($2::uuid IS NULL OR id <> $2::uuid) LIMIT 1",
      [email, excludeId],
    )).rows[0]),
  create: (fields) => table.insert(fields),
  update: (id, fields) => table.update(id, fields),
  remove: (id) => table.removeById(id),
};
