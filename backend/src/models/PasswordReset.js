const { query } = require("../config/db");
const { toDoc, defineTable } = require("../db/helpers");

// One pending password reset (table password_resets; only the newest request is kept). The link token and the code are stored as hashes only.
//   expiresAt: the link stops working after this time (the service refuses an expired link; deleteAll() clears old rows)
//   codeHash: hash of the current 6-digit code; attempts: wrong codes entered
const table = defineTable("password_resets", { columns: ["tokenHash", "expiresAt", "codeHash", "codeExpiresAt", "codeSentAt", "codesSent", "attempts"] });

module.exports = {
  deleteAll: async () => (await query("DELETE FROM password_resets")).rowCount,
  create: (fields) => table.insert(fields),
  findByTokenHash: async (tokenHash) => toDoc((await query("SELECT * FROM password_resets WHERE token_hash = $1", [tokenHash])).rows[0]),
  update: (id, fields) => table.update(id, fields),
};
