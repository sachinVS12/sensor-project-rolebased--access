const { query, isTimescale } = require("../config/db");
const { toDoc, toDocs, defineTable } = require("../db/helpers");
const { createTtlCache } = require("../utils/ttlCache");

// The Dashboard and the Location map ask for these totals every 10-15 seconds from every open browser, and each one scans
// the uplink table. Sharing the answer for 5 seconds keeps them cheap with many tabs open; the screens refresh slower than that.
const SHARE_MS = Number(process.env.AGGREGATE_CACHE_MS) >= 0 ? Number(process.env.AGGREGATE_CACHE_MS) : 5000;
const shared = createTtlCache(SHARE_MS);
const minute = (d) => Math.floor(new Date(d).getTime() / 60000);   // "since" moves every call: round it so calls can share

// Uplinks received from the MQTT broker (table sensor_data).
// decodedPayload.kind = "partial" marks a saved unfinished chunk dataset: it is not an uplink of its own (no RSSI / SNR).
const table = defineTable("sensor_data", {
  columns: ["deviceName", "devEui", "timestamp", "rssi", "snr", "fPort", "data", "decodedPayload", "gatewayId", "frequency", "dataRate", "spreadingFactor", "fCnt"],
  json: ["decodedPayload"],
  timestamps: true,
  idType: "bigint",
});

const NOT_PARTIAL = `(decoded_payload->>'kind') IS DISTINCT FROM 'partial'`;   // also true when there is no payload / no kind
const HAS_GATEWAY = `gateway_id IS NOT NULL AND gateway_id <> ''`;

module.exports = {
  ...table,
  // a hypertable's own statistics / size live in TimescaleDB functions: the parent table alone reports almost nothing
  async estimatedCount() {
    if (!isTimescale()) return table.estimatedCount();
    const est = Number((await query("SELECT approximate_row_count('sensor_data') AS n")).rows[0]?.n);
    if (Number.isFinite(est) && est >= 100000) return est;
    return Number((await query("SELECT count(*) AS n FROM sensor_data")).rows[0].n);
  },
  async dataSize() {
    if (!isTimescale()) return table.dataSize();
    return Number((await query("SELECT hypertable_size('sensor_data') AS n")).rows[0].n);
  },

  // TimescaleDB only: drop chunks older than `days` automatically (days <= 0 removes the policy). Whole chunks go, so the oldest
  // data can stay up to one chunk (7 days) longer than the setting.
  async applyRetentionPolicy(days) {
    await query("SELECT remove_retention_policy('sensor_data', if_exists => true)");
    if (days > 0) await query("SELECT add_retention_policy('sensor_data', make_interval(secs => $1::double precision))", [days * 86400]);
  },

  async create(fields) {
    const when = new Date(fields.timestamp);
    if (Number.isNaN(when.getTime())) throw new Error(`Invalid uplink time: ${fields.timestamp}`);
    return table.insert({ ...fields, timestamp: when });
  },

  // the newest uplink of every device that is not a "partial" dataset (fills the tabular view on page load)
  async latestPerDevice() {
    return toDocs(await query(
      `SELECT DISTINCT ON (dev_eui) * FROM sensor_data WHERE ${NOT_PARTIAL} ORDER BY dev_eui, "timestamp" DESC`,
    ));
  },

  // [{ gatewayId, lastSeen: Date }]  when each gateway was last heard (index gateway_id + timestamp)
  lastSeenPerGateway() {
    return shared("lastSeen", async () => {
    const res = await query(`SELECT gateway_id, max("timestamp") AS last_seen FROM sensor_data WHERE ${HAS_GATEWAY} GROUP BY gateway_id`);
    return res.rows.map((r) => ({ gatewayId: r.gateway_id, lastSeen: r.last_seen }));
    });
  },

  // [{ gatewayId, count }]  uplinks per gateway since a time
  countPerGateway(since) {
    return shared(`perGateway:${minute(since)}`, async () => {
      const res = await query(`SELECT gateway_id, count(*) AS n FROM sensor_data WHERE "timestamp" >= $1 AND ${HAS_GATEWAY} GROUP BY gateway_id`, [since]);
      return res.rows.map((r) => ({ gatewayId: r.gateway_id, count: Number(r.n) }));
    });
  },

  // [{ hour: "2026-12-09T05:00:00.000Z", count }]  uplinks per UTC hour since a time (partial datasets are not uplinks)
  countPerHour(since) {
    return shared(`perHour:${minute(since)}`, async () => {
    const res = await query(
      `SELECT to_char(date_trunc('hour', "timestamp" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS".000Z"') AS hour, count(*) AS n
         FROM sensor_data WHERE "timestamp" >= $1 AND ${NOT_PARTIAL} GROUP BY 1`,
      [since],
    );
    return res.rows.map((r) => ({ hour: r.hour, count: Number(r.n) }));
    });
  },

  // [{ day: "2026-12-09", count }]  uplinks per UTC day since a time
  async countPerDay(since) {
    const res = await query(
      `SELECT to_char("timestamp" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*) AS n FROM sensor_data WHERE "timestamp" >= $1 GROUP BY 1`,
      [since],
    );
    return res.rows.map((r) => ({ day: r.day, count: Number(r.n) }));
  },

  // [{ devEui, name, count }]  the devices with the most uplinks since a time (name = the newest name saved for that DevEUI)
  async topDevices(since, limit) {
    const res = await query(
      `SELECT dev_eui, (array_agg(device_name ORDER BY "timestamp" DESC))[1] AS name, count(*) AS n
         FROM sensor_data WHERE "timestamp" >= $1 GROUP BY dev_eui ORDER BY n DESC, dev_eui LIMIT $2`,
      [since, limit],
    );
    return res.rows.map((r) => ({ devEui: r.dev_eui, name: r.name, count: Number(r.n) }));
  },

  // the saved uplinks of a device follow it to its new DevEUI; returns how many
  moveDevice: async (oldEui, newEui) => (await query("UPDATE sensor_data SET dev_eui = $2, updated_at = now() WHERE dev_eui = $1", [oldEui, newEui])).rowCount,

  // SENSOR_DATA_RETENTION_DAYS: deletes uplinks older than this many days, 10 000 at a time (a first run on a big table never holds one
  // huge transaction); returns how many were deleted
  async deleteOlderThanDays(days, batch = 10000) {
    let total = 0;
    for (;;) {
      const res = await query(
        `DELETE FROM sensor_data WHERE id IN (
           SELECT id FROM sensor_data WHERE "timestamp" < now() - make_interval(secs => $1::double precision) ORDER BY "timestamp" LIMIT $2)`,
        [days * 86400, batch],
      );
      total += res.rowCount;
      if (res.rowCount < batch) return total;
    }
  },
};
