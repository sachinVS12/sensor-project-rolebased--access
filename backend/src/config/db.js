// Settings come straight from the environment (.env is loaded by config/env.js for the server, and by scripts/sender.js for the script),
// so this file also works for the scripts without the login settings of the server:
//   DATABASE_URL        postgresql://user:password@host:5432/sensors
//   DATABASE_SSL        "" = no TLS, "true" = TLS with certificate check, "no-verify" = TLS without checking the certificate (self-signed servers)
//   DATABASE_POOL_MAX   most connections kept open (default 10)
//   TIMESCALEDB / TIMESCALE_COMPRESS_AFTER_DAYS   see db/timescale.js

// PostgreSQL connection pool (the "pg" package is loaded on first use, so code that never touches the database
// - like most of the tests - does not need it).
let pool = null;
let timescale = { enabled: false };   // set by connectDB: is sensor_data a TimescaleDB hypertable?
const isTimescale = () => timescale.enabled;

function getPool() {
  if (pool) return pool;
  const { Pool, types } = require("pg");
  // bigint (int8) comes back as a string by default; counts and frame counters here are far below 2^53
  types.setTypeParser(20, (v) => Number(v));
  const mode = (process.env.DATABASE_SSL || "").trim().toLowerCase();
  const ssl = mode === "true" || mode === "require" ? true : mode === "no-verify" ? { rejectUnauthorized: false } : undefined;
  const max = Number(process.env.DATABASE_POOL_MAX) > 0 ? Number(process.env.DATABASE_POOL_MAX) : 10;
  pool = new Pool({ connectionString: process.env.DATABASE_URL, max, ssl });
  // an idle client that loses its connection must not crash the process
  pool.on("error", (err) => console.error("❌ PostgreSQL pool error:", err.message));
  return pool;
}

// query(text, values) -> pg result ({ rows, rowCount })
const query = (text, values) => getPool().query(text, values);

// Runs fn(client) between BEGIN and COMMIT on one connection; any error rolls everything back.
// client.query has the same shape as query() above.
async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try { await client.query("ROLLBACK"); } catch { /* the connection is already gone */ }
    throw err;
  } finally {
    client.release();
  }
}

// CREATE EXTENSION on a brand-new connection (TimescaleDB wants it to be the first command of a session)
async function createTimescaleExtension() {
  const { Client } = require("pg");
  const ssl = getPool().options.ssl;
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl });
  await client.connect();
  try {
    await client.query("CREATE EXTENSION IF NOT EXISTS timescaledb");
  } finally {
    await client.end();
  }
}

// Connects, creates the tables that do not exist yet (db/schema.js) and turns sensor_data into a TimescaleDB hypertable
// when the server has TimescaleDB (db/timescale.js). Safe to run at every start.
async function connectDB() {
  try {
    await query("SELECT 1");
    await require("../db/schema").ensureSchema(withTransaction);
    timescale = await require("../db/timescale").ensureTimescale(
      {
        mode: (process.env.TIMESCALEDB || "auto").trim().toLowerCase(),
        compressAfterDays: Math.max(0, Number(process.env.TIMESCALE_COMPRESS_AFTER_DAYS) || 0),
      },
      { query, withTransaction, createExtension: createTimescaleExtension },
    );
    console.log(`✅ Connected to PostgreSQL${timescale.enabled ? ` + TimescaleDB ${timescale.version} (sensor_data is a hypertable)` : ""}`);
  } catch (err) {
    console.error("❌ PostgreSQL connection error:", err.message);
    process.exit(1);
  }
}

async function closeDB() {
  if (!pool) return;
  const p = pool;
  pool = null;
  await p.end();
}

module.exports = { connectDB, closeDB, query, withTransaction, getPool, isTimescale };
