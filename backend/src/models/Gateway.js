const { query } = require("../config/db");
const { toDoc, toDocs, defineTable } = require("../db/helpers");

// Gateways of this dashboard (table gateways).
// regionId: ChirpStack region config ID (e.g. eu868, in865), kept in ChirpStack as the gateway tag "region_id".
// latitude / longitude / altitude: location on the map (Location page), null = not placed yet.
const table = defineTable("gateways", {
  columns: ["gatewayName", "gatewayEui", "destinationIp", "port", "mode", "regionId", "latitude", "longitude", "altitude", "createdAt"],
});

module.exports = {
  ...table,
  // every gateway, oldest first
  list: async () => toDocs(await query("SELECT * FROM gateways ORDER BY created_at, id")),
  findById: table.findById,
  // a gateway with this EUI or this name (used to refuse duplicates); excludeId skips the gateway that is being edited
  findByEuiOrName: async (eui, name, excludeId = null) =>
    toDoc((await query(
      "SELECT * FROM gateways WHERE (gateway_eui = $1 OR gateway_name = $2) AND ($3::uuid IS NULL OR id <> $3::uuid) LIMIT 1",
      [eui, name, excludeId],
    )).rows[0]),
  create: (fields) => table.insert(fields),
  update: (id, fields) => table.update(id, fields),
  remove: (id) => table.removeById(id),
};
