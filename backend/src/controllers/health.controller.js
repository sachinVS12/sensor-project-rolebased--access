const { query } = require("../config/db");
const { isConnected } = require("../services/mqtt.service");

// GET /api/health  (no login): for a load balancer, Docker HEALTHCHECK, systemd or an uptime monitor.
//   200 { status: "ok", database: "ok", mqtt: "connected" | "disconnected", uptimeSeconds }
//   503 when the database does not answer within 2 seconds (the app cannot work without it). MQTT down is reported, not fatal:
//   the dashboard still works and the client reconnects by itself.
// Nothing secret in the answer (no versions, hosts or counts).
const DB_TIMEOUT_MS = 2000;

const health = async (req, res) => {
  let database = "ok";
  let timer;
  try {
    await Promise.race([
      query("SELECT 1"),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), DB_TIMEOUT_MS); }),
    ]);
  } catch {
    database = "unreachable";
  } finally {
    clearTimeout(timer);
  }
  res.setHeader("Cache-Control", "no-store");
  res.status(database === "ok" ? 200 : 503).json({
    status: database === "ok" ? "ok" : "error",
    database,
    mqtt: isConnected() ? "connected" : "disconnected",
    uptimeSeconds: Math.round(process.uptime()),
  });
};

module.exports = { health };
