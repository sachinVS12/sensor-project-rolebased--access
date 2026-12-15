// Sensor data retention: SENSOR_DATA_RETENTION_DAYS > 0 removes uplinks older than that many days. 0 = nothing is deleted.
//   TimescaleDB: a retention policy inside the database drops old chunks (fast, nothing runs in this server).
//   plain PostgreSQL: this server deletes the old rows once at start and then every hour.
// Runs at every start, so changing the setting in .env is enough.
const HOUR_MS = 60 * 60 * 1000;
let timer = null;

async function ensureSensorDataRetention(days, { intervalMs = HOUR_MS } = {}) {
  const SensorData = require("../models/SensorData");
  clearInterval(timer);
  timer = null;

  if (require("../config/db").isTimescale()) {
    await SensorData.applyRetentionPolicy(days > 0 ? days : 0);
    console.log(days > 0
      ? `🗄️  TimescaleDB drops sensor data older than ${days} day(s) automatically (whole weekly chunks)`
      : "🗄️  Sensor data is kept forever (set SENSOR_DATA_RETENTION_DAYS in .env to drop old uplinks automatically)");
    return;
  }

  if (!(days > 0)) {
    console.log("🗄️  Sensor data is kept forever (set SENSOR_DATA_RETENTION_DAYS in .env to delete old uplinks automatically)");
    return;
  }

  const purge = async () => {
    try {
      const n = await SensorData.deleteOlderThanDays(days);
      if (n) console.log(`🗄️  Deleted ${n} uplink(s) older than ${days} day(s)`);
    } catch (err) {
      console.error("❌ Could not delete old uplinks:", err.message);
    }
  };
  console.log(`🗄️  Sensor data older than ${days} day(s) is deleted automatically`);
  await purge();
  timer = setInterval(purge, intervalMs);
  timer.unref?.();   // never keeps the process alive
}

function stopRetention() {
  clearInterval(timer);
  timer = null;
}

module.exports = { ensureSensorDataRetention, stopRetention };
