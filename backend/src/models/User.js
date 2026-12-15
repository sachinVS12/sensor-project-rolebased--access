const { query, withTransaction } = require("../config/db");
const { toDoc, toDocs, defineTable } = require("../db/helpers");

// Users of the Users page (table users): a person with a name, an e-mail, a password (only as a scrypt hash), the company
// they belong to, an address (label + address) and the managers they report to (table user_managers, many to many).
const table = defineTable("users", {
  columns: ["fullName", "email", "passwordHash", "companyId", "addressLabel", "address"],
  timestamps: true,
});

// the rows of the list: company name and the reporting managers as [{ _id, fullName }]
const LIST_SQL = `
  SELECT u.*, c.company_name,
         COALESCE(json_agg(json_build_object('_id', m.id::text, 'fullName', m.full_name) ORDER BY m.full_name)
                  FILTER (WHERE m.id IS NOT NULL), '[]'::json) AS managers
    FROM users u
    LEFT JOIN companies c ON c.id = u.company_id
    LEFT JOIN user_managers um ON um.user_id = u.id
    LEFT JOIN managers m ON m.id = um.manager_id
   GROUP BY u.id, c.company_name
   ORDER BY u.created_at, u.id`;

// the (query) function of one transaction, in the shape the table helper expects
const inTx = (client) => (sql, params) => client.query(sql, params);

async function setManagers(client, userId, managerIds) {
  await client.query("DELETE FROM user_managers WHERE user_id = $1::uuid", [userId]);
  if (managerIds.length) {
    await client.query(
      "INSERT INTO user_managers (user_id, manager_id) SELECT $1::uuid, unnest($2::uuid[]) ON CONFLICT DO NOTHING",
      [userId, managerIds],
    );
  }
}

module.exports = {
  ...table,
  list: async () => toDocs(await query(LIST_SQL)),
  findById: table.findById,
  // the user with this e-mail (any upper / lower case); excludeId skips the user that is being edited
  findByEmail: async (email, excludeId = null) =>
    toDoc((await query(
      "SELECT * FROM users WHERE lower(email) = lower($1) AND ($2::uuid IS NULL OR id <> $2::uuid) LIMIT 1",
      [email, excludeId],
    )).rows[0]),
  // the managers (of Managers page) with these ids: [{ _id, companyId }]
  managersByIds: async (ids) => (ids.length
    ? toDocs(await query("SELECT id, company_id FROM managers WHERE id = ANY($1::uuid[])", [ids]))
    : []),
  // the user and the links to its managers are saved together or not at all
  create: (fields, managerIds) => withTransaction(async (client) => {
    const user = await table.insert(fields, inTx(client));
    await setManagers(client, user._id, managerIds);
    return user;
  }),
  update: (id, fields, managerIds) => withTransaction(async (client) => {
    const user = await table.update(id, fields, inTx(client));
    if (user) await setManagers(client, id, managerIds);
    return user;
  }),
  remove: (id) => table.removeById(id),
};
