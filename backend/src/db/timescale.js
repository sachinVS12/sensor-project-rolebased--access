// TimescaleDB for the uplinks: sensor_data becomes a hypertable (one chunk per week, split on "timestamp").
//   TIMESCALEDB                   auto (default) = use it when the server has it, else a plain table with a warning
//                                 true  = required: the server refuses to start without it
//                                 false = never use it
//   TIMESCALE_COMPRESS_AFTER_DAYS 0 (default) = no compression; N = chunks older than N days are compressed (segmented by DevEUI).
//                                 Changing the DevEUI of a device edits its old uplinks, which a compressed chunk may refuse: keep it off if you edit DevEUIs often.
// Retention (SENSOR_DATA_RETENTION_DAYS) uses a Timescale retention policy, which drops whole chunks; see services/retention.js.
const TABLE = "sensor_data";

// deps: { query, withTransaction, createExtension }  (config/db.js; createExtension runs CREATE EXTENSION on a brand-new connection,
// as TimescaleDB requires it to be the first command of a session)
async function ensureTimescale({ mode = "auto", compressAfterDays = 0 }, deps) {
  const { query, withTransaction, createExtension } = deps;
  if (mode === "false") return { enabled: false, reason: "TIMESCALEDB=false" };

  let createError = null;
  try {
    await createExtension();
  } catch (err) {
    createError = err;   // not installed on the server, or this user may not create extensions: checked below
  }
  const ext = (await query("SELECT extversion FROM pg_extension WHERE extname = 'timescaledb'")).rows[0];
  if (!ext) {
    const why = createError ? createError.message : "the extension is not installed in this database";
    if (mode === "true") throw new Error(`TimescaleDB is required (TIMESCALEDB=true) but not available: ${why}`);
    console.warn(`⚠️  TimescaleDB is not available (${why}). sensor_data stays a plain PostgreSQL table.`);
    return { enabled: false, reason: why };
  }

  await withTransaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(727002)");
    const isHyper = (await client.query("SELECT 1 FROM timescaledb_information.hypertables WHERE hypertable_name = $1", [TABLE])).rowCount > 0;
    if (!isHyper) {
      // a hypertable's primary key must contain the time column: (id, "timestamp") instead of id alone
      const pk = (await client.query(
        `SELECT c.conname, array_agg(a.attname::text) AS cols FROM pg_constraint c
           JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
          WHERE c.conrelid = $1::regclass AND c.contype = 'p' GROUP BY c.conname`, [TABLE],
      )).rows[0];
      if (pk && !pk.cols.includes("timestamp")) {
        await client.query(`ALTER TABLE ${TABLE} DROP CONSTRAINT "${pk.conname}"`);
        await client.query(`ALTER TABLE ${TABLE} ADD PRIMARY KEY (id, "timestamp")`);
      }
      await client.query(
        `SELECT create_hypertable('${TABLE}', 'timestamp', chunk_time_interval => INTERVAL '7 days', migrate_data => true, if_not_exists => true)`,
      );
    }

    const hasJob = async (proc) => (await client.query(
      "SELECT 1 FROM timescaledb_information.jobs WHERE hypertable_name = $1 AND proc_name = $2", [TABLE, proc])).rowCount > 0;
    if (compressAfterDays > 0) {
      await client.query(`ALTER TABLE ${TABLE} SET (timescaledb.compress, timescaledb.compress_segmentby = 'dev_eui', timescaledb.compress_orderby = '"timestamp" DESC')`);
      if (await hasJob("policy_compression")) await client.query("SELECT remove_compression_policy($1, if_exists => true)", [TABLE]);
      await client.query("SELECT add_compression_policy($1, make_interval(secs => $2::double precision))", [TABLE, compressAfterDays * 86400]);
    } else if (await hasJob("policy_compression")) {
      await client.query("SELECT remove_compression_policy($1, if_exists => true)", [TABLE]);
    }
  });
  return { enabled: true, version: ext.extversion };
}

module.exports = { ensureTimescale, TABLE };
