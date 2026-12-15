// Imports a JSON backup (Settings > Database Backup, format "json") into the PostgreSQL database of DATABASE_URL.
//   npm run import-backup -- path/to/sensors-backup-20261209-103000.json
// The tables are created if needed. The database must be empty of gateways, devices and received data, unless you add --allow-non-empty.
require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") });

const file = process.argv[2];
const allowNonEmpty = process.argv.includes("--allow-non-empty");

async function main() {
  if (!file || file.startsWith("--")) {
    console.error("Usage: npm run import-backup -- <backup.json> [--allow-non-empty]");
    process.exit(1);
  }
  if (!process.env.DATABASE_URL) {
    console.error("❌ DATABASE_URL is missing in .env");
    process.exit(1);
  }
  if (!require("fs").existsSync(file)) {
    console.error(`❌ File not found: ${file}`);
    process.exit(1);
  }

  const { connectDB, closeDB, query } = require("../src/config/db");
  await connectDB();
  try {
    if (!allowNonEmpty) {
      const r = await query("SELECT (SELECT count(*) FROM gateways) AS g, (SELECT count(*) FROM nodes) AS n, (SELECT count(*) FROM sensor_data) AS s");
      const { g, n, s } = r.rows[0];
      if (Number(g) || Number(n) || Number(s)) {
        console.error(`❌ The database already has data (${g} gateways, ${n} devices, ${s} uplinks). Nothing was imported. Use --allow-non-empty to import anyway.`);
        process.exitCode = 1;
        return;
      }
    }
    const { importBackup } = require("../src/services/backupImport");
    const models = {
      Gateway: require("../src/models/Gateway"),
      Node: require("../src/models/Node"),
      UserPreference: require("../src/models/UserPreference"),
      SensorData: require("../src/models/SensorData"),
    };
    console.log(`📥 Importing ${file} ...`);
    const counts = await importBackup(file, models, console.log);
    console.log(`✅ Imported ${counts.gateways} gateway(s), ${counts.devices} device(s), ${counts.admin} admin profile(s), ${counts.receivedData} uplink(s).`);
    console.log("ℹ️  Feed data, downlinks, topology drawings, the ChirpStack settings and the saved password are not part of a backup: enter them again.");
  } catch (err) {
    console.error("❌ Import failed:", err.message);
    process.exitCode = 1;
  } finally {
    await closeDB();
  }
}

main();
