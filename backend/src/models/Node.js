const { query } = require("../config/db");
const { toDoc, toDocs, defineTable } = require("../db/helpers");

// Devices of this dashboard (table nodes).
// gatewayId: the gateway the device uses (null = none); deviceProfileId: ChirpStack device profile ('' = not known);
// isDisabled: the device is switched off (ChirpStack ignores its uplinks).
const table = defineTable("nodes", {
  columns: ["deviceName", "devEui", "joinEui", "applicationId", "mqttTopic", "mode", "gatewayId", "deviceProfileId", "isDisabled", "createdAt"],
});

module.exports = {
  ...table,
  list: async () => toDocs(await query("SELECT * FROM nodes ORDER BY created_at, id")),
  // id, name, DevEUI and application of every device, sorted by name (scripts/sender.js)
  listBasic: async () => toDocs(await query("SELECT id, device_name, dev_eui, application_id FROM nodes ORDER BY device_name")),
  count: async () => Number((await query("SELECT count(*) AS n FROM nodes")).rows[0].n),
  findById: table.findById,
  findByDevEui: async (devEui) => toDoc((await query("SELECT * FROM nodes WHERE dev_eui = $1", [devEui])).rows[0]),
  // devices of one ChirpStack application (the application ID is compared without regard to upper / lower case)
  findByApplication: async (applicationId) =>
    toDocs(await query("SELECT * FROM nodes WHERE lower(application_id) = lower($1) ORDER BY created_at, id", [applicationId])),
  // a device with this DevEUI or name (used to refuse duplicates); excludeId skips the device that is being edited
  findByEuiOrName: async (devEui, name, excludeId = null) =>
    toDoc((await query(
      "SELECT * FROM nodes WHERE (dev_eui = $1 OR device_name = $2) AND ($3::uuid IS NULL OR id <> $3::uuid) LIMIT 1",
      [devEui, name, excludeId],
    )).rows[0]),
  // is another device already using this MQTT topic?
  topicInUse: async (topic, excludeId = null) =>
    (await query("SELECT 1 FROM nodes WHERE mqtt_topic = $1 AND ($2::uuid IS NULL OR id <> $2::uuid) LIMIT 1", [topic, excludeId])).rowCount > 0,
  // devices that used this gateway have none any more; returns how many
  clearGateway: async (gatewayId) => (await query("UPDATE nodes SET gateway_id = NULL WHERE gateway_id = $1::uuid", [gatewayId])).rowCount,
  create: (fields) => table.insert(fields),
  update: (id, fields) => table.update(id, fields),
  remove: (id) => table.removeById(id),
};
