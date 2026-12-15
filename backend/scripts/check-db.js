// Checks that the PostgreSQL / TimescaleDB database matches the design of the app:   npm run check-db
// Prints PASS / FAIL / INFO lines and exits with code 1 when something is wrong. Changes nothing.
require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") });

const EXPECTED = {
  gateways: ["id", "gateway_name", "gateway_eui", "destination_ip", "port", "mode", "region_id", "latitude", "longitude", "altitude", "created_at"],
  nodes: ["id", "device_name", "dev_eui", "join_eui", "application_id", "mqtt_topic", "mode", "gateway_id", "device_profile_id", "created_at"],
  sensor_data: ["id", "device_name", "dev_eui", "timestamp", "rssi", "snr", "f_port", "data", "decoded_payload", "gateway_id", "frequency", "data_rate", "spreading_factor", "f_cnt", "created_at", "updated_at"],
  downlinks: ["id", "dev_eui", "device_name", "application_id", "f_port", "confirmed", "data", "data_hex", "message_id", "chunk_index", "chunk_total", "status", "error", "f_cnt_down", "transmitted_at", "acknowledged_at", "created_at", "updated_at"],
  feed_data: ["id", "dev_eui", "device_name", "frame_port", "purpose", "source_file", "created_at", "updated_at"],
  topologies: ["id", "key", "nodes", "edges", "created_at", "updated_at"],
  user_preferences: ["id", "username", "theme", "full_name", "email", "address_label", "address", "photo", "created_at", "updated_at"],
  credentials: ["id", "key", "password_hash", "changed_at"],
  password_resets: ["id", "token_hash", "expires_at", "code_hash", "code_expires_at", "code_sent_at", "codes_sent", "attempts"],
  chirpstack_settings: ["id", "key", "api_url", "api_token_sealed", "tenant_id", "created_at", "updated_at"],
  tenant_credentials: ["id", "tenant_name", "tenant_id", "api_key_id", "api_token_enc", "created_by", "last_validated_at", "last_validation_ok", "created_at", "updated_at"],
};
// column types that matter (a wrong type breaks queries or loses precision)
const TYPES = {
  "sensor_data.timestamp": "timestamp with time zone", "sensor_data.decoded_payload": "jsonb", "sensor_data.id": "bigint",
  "sensor_data.f_cnt": "bigint", "sensor_data.frequency": "double precision", "nodes.id": "uuid", "nodes.gateway_id": "uuid",
  "gateways.id": "uuid", "downlinks.id": "uuid", "topologies.nodes": "jsonb", "topologies.edges": "jsonb",
};
// UNIQUE constraints (as column lists) the app relies on to refuse duplicates
const UNIQUE = {
  gateways: [["gateway_name"], ["gateway_eui"]], nodes: [["device_name"], ["dev_eui"]], feed_data: [["dev_eui", "frame_port"]],
  topologies: [["key"]], tenant_credentials: [["tenant_id"]], user_preferences: [["username"]], credentials: [["key"]], password_resets: [["token_hash"]], chirpstack_settings: [["key"]],
};
const INDEXES = [
  "sensor_data_dev_eui_ts_idx", "sensor_data_gateway_ts_idx", "sensor_data_ts_idx", "nodes_gateway_id_idx", "nodes_mqtt_topic_idx",
  "nodes_application_id_idx", "downlinks_dev_eui_idx", "downlinks_message_id_idx", "downlinks_created_idx",
];

let failed = 0;
const pass = (m) => console.log(`  PASS  ${m}`);
const fail = (m) => { failed++; console.log(`  FAIL  ${m}`); };
const info = (m) => console.log(`  INFO  ${m}`);
const check = (ok, good, bad) => (ok ? pass(good) : fail(bad));

async function main() {
  if (!process.env.DATABASE_URL) { console.error("❌ DATABASE_URL is missing in .env"); process.exit(1); }
  const { query, closeDB } = require("../src/config/db");
  try {
    const v = (await query("SHOW server_version")).rows[0].server_version;
    console.log(`PostgreSQL ${v}`);

    console.log("\nTables and columns");
    const cols = {};
    for (const r of (await query("SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = current_schema()")).rows) {
      (cols[r.table_name] ||= {})[r.column_name] = r.data_type;
    }
    for (const [table, expected] of Object.entries(EXPECTED)) {
      if (!cols[table]) { fail(`table ${table} is missing`); continue; }
      const have = Object.keys(cols[table]);
      const missing = expected.filter((c) => !have.includes(c));
      const extra = have.filter((c) => !expected.includes(c));
      check(!missing.length, `${table}: all ${expected.length} columns`, `${table}: missing column(s) ${missing.join(", ")}`);
      if (extra.length) info(`${table}: extra column(s) ${extra.join(", ")} (not used by the app)`);
    }
    for (const [key, type] of Object.entries(TYPES)) {
      const [t, c] = key.split(".");
      if (cols[t] && cols[t][c]) check(cols[t][c] === type, `${key} is ${type}`, `${key} is ${cols[t][c]}, expected ${type}`);
    }

    console.log("\nKeys and constraints");
    const cons = (await query(
      `SELECT c.conrelid::regclass::text AS tbl, c.contype, array_agg(a.attname::text ORDER BY a.attname) AS cols
         FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
        WHERE c.connamespace = current_schema()::regnamespace GROUP BY c.oid, c.conrelid, c.contype`,
    )).rows;
    const pk = cons.find((c) => c.tbl === "sensor_data" && c.contype === "p");
    check(pk && pk.cols.includes("id") && pk.cols.includes("timestamp"), 'sensor_data primary key is (id, "timestamp")', 'sensor_data primary key must contain id and "timestamp"');
    for (const [table, lists] of Object.entries(UNIQUE)) {
      for (const list of lists) {
        const want = [...list].sort().join(",");
        const ok = cons.some((c) => c.tbl === table && (c.contype === "u" || c.contype === "p") && [...c.cols].sort().join(",") === want);
        check(ok, `${table}: unique (${list.join(", ")})`, `${table}: no unique constraint on (${list.join(", ")})`);
      }
    }
    const fk = (await query(
      `SELECT confdeltype FROM pg_constraint WHERE contype = 'f' AND conrelid = 'nodes'::regclass AND confrelid = 'gateways'::regclass`,
    )).rows[0];
    check(fk && fk.confdeltype === "n", "nodes.gateway_id -> gateways.id (deleting a gateway unlinks its devices)", "foreign key nodes.gateway_id -> gateways.id with ON DELETE SET NULL is missing");

    console.log("\nIndexes");
    const have = new Set((await query("SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()")).rows.map((r) => r.indexname));
    for (const i of INDEXES) check(have.has(i), `index ${i}`, `index ${i} is missing`);

    console.log("\nTimescaleDB");
    const ext = (await query("SELECT extversion FROM pg_extension WHERE extname = 'timescaledb'")).rows[0];
    const mode = (process.env.TIMESCALEDB || "auto").toLowerCase();
    if (!ext) {
      (mode === "true" ? fail : info)(`the timescaledb extension is not installed in this database (TIMESCALEDB=${mode})`);
    } else {
      pass(`extension timescaledb ${ext.extversion}`);
      const h = (await query("SELECT num_chunks, compression_enabled FROM timescaledb_information.hypertables WHERE hypertable_name = 'sensor_data'")).rows[0];
      check(!!h, "sensor_data is a hypertable", "sensor_data is NOT a hypertable (start the server once, or run: npm run import-backup / npm run dev)");
      if (h) {
        info(`${h.num_chunks} chunk(s), compression ${h.compression_enabled ? "on" : "off"}`);
        const dim = (await query("SELECT column_name, time_interval FROM timescaledb_information.dimensions WHERE hypertable_name = 'sensor_data'")).rows[0];
        check(dim && dim.column_name === "timestamp", 'partitioned on "timestamp"', `partitioned on ${dim && dim.column_name}, expected "timestamp"`);
        if (dim) info(`chunk size: ${JSON.stringify(dim.time_interval)}`);
        const jobs = (await query("SELECT proc_name, config FROM timescaledb_information.jobs WHERE hypertable_name = 'sensor_data'")).rows;
        const ret = jobs.find((j) => j.proc_name === "policy_retention");
        const days = Number(process.env.SENSOR_DATA_RETENTION_DAYS) || 0;
        check(days > 0 ? !!ret : !ret, days > 0 ? `retention policy exists (${days} days in .env)` : "no retention policy (SENSOR_DATA_RETENTION_DAYS = 0)", days > 0 ? "SENSOR_DATA_RETENTION_DAYS is set but there is no retention policy (restart the server)" : "a retention policy exists but SENSOR_DATA_RETENTION_DAYS is 0 (restart the server)");
      }
    }

    console.log("\nData");
    const n = (await query("SELECT (SELECT count(*) FROM gateways) AS g, (SELECT count(*) FROM nodes) AS n, (SELECT count(*) FROM sensor_data) AS s, (SELECT count(*) FROM downlinks) AS d")).rows[0];
    info(`${n.g} gateway(s), ${n.n} device(s), ${n.s} uplink(s), ${n.d} downlink(s)`);
    const orphans = (await query("SELECT count(DISTINCT dev_eui) AS c FROM sensor_data WHERE dev_eui NOT IN (SELECT dev_eui FROM nodes)")).rows[0].c;
    (Number(orphans) ? info : pass)(Number(orphans) ? `uplinks of ${orphans} DevEUI(s) that are not registered devices (normal for unknown devices)` : "every uplink belongs to a registered device");
    const bad = (await query("SELECT count(*) AS c FROM nodes WHERE dev_eui <> lower(dev_eui)")).rows[0].c;
    check(Number(bad) === 0, "all device DevEUIs are lower case", `${bad} device(s) have an upper-case DevEUI (uplinks are matched in lower case)`);
  } catch (err) {
    fail(`could not check the database: ${err.message}`);
  } finally {
    await closeDB();
  }
  console.log(failed ? `\n❌ ${failed} problem(s) found` : "\n✅ The database matches the design");
  process.exitCode = failed ? 1 : 0;
}

main();
