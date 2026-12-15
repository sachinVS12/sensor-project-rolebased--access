const { query } = require("../config/db");
const { toDoc, defineTable } = require("../db/helpers");

// The password chosen through "Forgot password" (table credentials, one row, key "admin"). It replaces ADMIN_PASSWORD /
// ADMIN_PASSWORD_HASH from .env, which cannot be rewritten by the server. Only the hash is stored.
const table = defineTable("credentials", { columns: ["key", "passwordHash", "changedAt"] });

module.exports = {
  findByKey: async (key) => toDoc((await query('SELECT * FROM credentials WHERE "key" = $1', [key])).rows[0]),
  save: (key, passwordHash, changedAt) => table.upsert("key", { key, passwordHash, changedAt }),
};
