const { query } = require("../config/db");
const { toDoc, toDocs, defineTable } = require("../db/helpers");

// Downlinks sent from the dashboard (table downlinks). ChirpStack keeps its own device queue;
// this table tracks what was sent and how far each message got: queued -> transmitted -> acknowledged (or failed).
const table = defineTable("downlinks", {
  columns: [
    "devEui", "deviceName", "applicationId", "fPort", "confirmed", "data", "dataHex", "messageId", "chunkIndex", "chunkTotal",
    "status", "error", "fCntDown", "transmittedAt", "acknowledgedAt", "createdAt",
  ],
  timestamps: true,
});

module.exports = {
  ...table,
  create: (fields) => table.insert(fields),
  update: (id, fields) => table.update(id, fields),
  remove: (id) => table.removeById(id),

  findById: table.findById,
  // every chunk of one message, in order
  listByMessage: async (messageId) =>
    toDocs(await query("SELECT * FROM downlinks WHERE message_id = $1 ORDER BY chunk_index", [messageId])),

  // newest first (chunks of one message in order), optionally only one device and / or one status
  async list({ devEui, status, limit = 200 } = {}) {
    return toDocs(await query(
      `SELECT * FROM downlinks WHERE ($1::text IS NULL OR dev_eui = $1) AND ($2::text IS NULL OR status = $2)
        ORDER BY created_at DESC, chunk_index ASC LIMIT $3`,
      [devEui || null, status || null, limit],
    ));
  },

  // txack event: the oldest queued downlink of the device is now transmitted (null when there is none)
  async markOldestTransmitted(devEui, fCntDown) {
    return toDoc((await query(
      `UPDATE downlinks SET status = 'transmitted', f_cnt_down = $2, transmitted_at = now(), updated_at = now()
        WHERE id = (SELECT id FROM downlinks WHERE dev_eui = $1 AND status = 'queued' ORDER BY created_at, chunk_index LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING *`,
      [devEui, Number.isFinite(Number(fCntDown)) && fCntDown !== null && fCntDown !== undefined ? Number(fCntDown) : null],
    )).rows[0]);
  },

  // ack event: the oldest transmitted confirmed downlink of the device is now acknowledged (null when there is none)
  async markOldestAcknowledged(devEui) {
    return toDoc((await query(
      `UPDATE downlinks SET status = 'acknowledged', acknowledged_at = now(), updated_at = now()
        WHERE id = (SELECT id FROM downlinks WHERE dev_eui = $1 AND status = 'transmitted' AND confirmed ORDER BY created_at, chunk_index LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING *`,
      [devEui],
    )).rows[0]);
  },

  // { queued, transmitted, acknowledged, failed }: how many downlinks have each status
  async countByStatus() {
    const res = await query("SELECT status, count(*) AS n FROM downlinks GROUP BY status");
    const out = { queued: 0, transmitted: 0, acknowledged: 0, failed: 0 };
    for (const r of res.rows) if (r.status in out) out[r.status] = Number(r.n);
    return out;
  },

  // a device's DevEUI changed: its downlinks follow it; returns how many
  moveDevice: async (oldEui, newEui, deviceName) =>
    (await query("UPDATE downlinks SET dev_eui = $2, device_name = $3, updated_at = now() WHERE dev_eui = $1", [oldEui, newEui, deviceName])).rowCount,
};
