const { query, withTransaction } = require("../config/db");
const { toDoc, toDocs, defineTable } = require("../db/helpers");

// Rows uploaded on the Downlink > Feed Data tab (Excel / CSV: "Frame Port" + "Purpose"), stored per device
// (table feed_data, unique per DevEUI + frame port).
const table = defineTable("feed_data", {
  columns: ["devEui", "deviceName", "framePort", "purpose", "sourceFile"],
  timestamps: true,
});

module.exports = {
  ...table,
  findByDevEuiAndPort: async (devEui, framePort) =>
    toDoc((await query("SELECT * FROM feed_data WHERE dev_eui = $1 AND frame_port = $2", [devEui, framePort])).rows[0]),
  listByDevEui: async (devEui) => toDocs(await query("SELECT * FROM feed_data WHERE dev_eui = $1 ORDER BY frame_port", [devEui])),
  // returns how many rows were deleted
  deleteByDevEui: async (devEui) => (await query("DELETE FROM feed_data WHERE dev_eui = $1", [devEui])).rowCount,

  // replaces the device's previous upload with the new rows in ONE transaction (a failure leaves the old upload as it was)
  // -> { removed, saved }
  async replaceForDevice(devEui, rows) {
    return withTransaction(async (client) => {
      const removed = (await client.query("DELETE FROM feed_data WHERE dev_eui = $1", [devEui])).rowCount;
      const saved = rows.length ? (await table.insertMany(rows, (sql, params) => client.query(sql, params))).length : 0;
      return { removed, saved };
    });
  },

  // a device was edited: its feed data follows it to the new DevEUI / name. Rows already left under the new DevEUI would clash with
  // the moved ones (unique DevEUI + port), so they are removed first. Returns how many rows moved.
  async moveDevice(oldEui, newEui, deviceName) {
    return withTransaction(async (client) => {
      if (oldEui !== newEui) await client.query("DELETE FROM feed_data WHERE dev_eui = $1", [newEui]);
      return (await client.query("UPDATE feed_data SET dev_eui = $2, device_name = $3, updated_at = now() WHERE dev_eui = $1", [oldEui, newEui, deviceName])).rowCount;
    });
  },
};
