const { query } = require("../config/db");
const { toDoc, toDocs, defineTable } = require("../db/helpers");

// Meters of the Digital Meters page (table digital_meters): name, meter ID (serial number), type, location, status, notes.
const table = defineTable("digital_meters", {
  columns: ["meterName", "meterId", "meterType", "location", "status", "notes"],
  timestamps: true,
});

module.exports = {
  ...table,
  // every meter, oldest first
  list: async () => toDocs(await query("SELECT * FROM digital_meters ORDER BY created_at, id")),
  findById: table.findById,
  // a meter with this name (any upper / lower case); excludeId skips the meter that is being edited
  findByName: async (name, excludeId = null) =>
    toDoc((await query(
      "SELECT * FROM digital_meters WHERE lower(meter_name) = lower($1) AND ($2::uuid IS NULL OR id <> $2::uuid) LIMIT 1",
      [name, excludeId],
    )).rows[0]),
  // a meter with this meter ID (any upper / lower case); excludeId skips the meter that is being edited
  findByMeterId: async (meterId, excludeId = null) =>
    toDoc((await query(
      "SELECT * FROM digital_meters WHERE lower(meter_id) = lower($1) AND ($2::uuid IS NULL OR id <> $2::uuid) LIMIT 1",
      [meterId, excludeId],
    )).rows[0]),
  create: (fields) => table.insert(fields),
  update: (id, fields) => table.update(id, fields),
  remove: (id) => table.removeById(id),
};
