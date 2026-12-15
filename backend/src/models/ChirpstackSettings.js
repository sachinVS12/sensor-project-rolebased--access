const { query } = require("../config/db");
const { toDoc, defineTable } = require("../db/helpers");

// The ChirpStack connection saved in Settings > ChirpStack (table chirpstack_settings, one row, key "chirpstack").
// An empty field means "use the value from .env". The API token is stored sealed (see services/chirpstackSettings.js), never as plain text
// when AUTH_SECRET / SETTINGS_SECRET is set. This table is NOT part of the Database Backup.
const table = defineTable("chirpstack_settings", { columns: ["key", "apiUrl", "apiTokenSealed", "tenantId"], timestamps: true });

module.exports = {
  findByKey: async (key) => toDoc((await query('SELECT * FROM chirpstack_settings WHERE "key" = $1', [key])).rows[0]),
  // writes only the given fields (creates the row the first time) and returns the saved row
  save: (key, fields) => table.upsert("key", { key, ...fields }),
};
