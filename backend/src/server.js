const http = require("http");
const { PORT, BROWSER_LOG_STREAM, SENSOR_DATA_RETENTION_DAYS, AUTH_DISABLED } = require("./config/env");        // loads .env and validates it first
const app = require("./app");
const { connectDB, closeDB } = require("./config/db");
const Node = require("./models/Node");
const { deviceNames } = require("./services/deviceRegistry");
const { ensureSensorDataRetention, stopRetention } = require("./services/retention");
const { initWebSocket, closeWebSocket, hookConsoleToWebSocket } = require("./services/websocket.service");
const { connectMqtt, disconnectMqtt, subscribeTopic } = require("./services/mqtt.service");

const server = http.createServer(app);

// Load device names from the database on startup and subscribe to each device's topic
async function loadDeviceNames() {
  try {
    const nodes = await Node.list();
    nodes.forEach((node) => {
      deviceNames[node.devEui.toLowerCase()] = node.deviceName;
      subscribeTopic(node.mqttTopic);
    });
    console.log(`📋 Loaded ${Object.keys(deviceNames).length} device names from database`);
  } catch (err) {
    console.error("❌ Error loading device names:", err.message);
  }
}

async function start() {
  initWebSocket(server);
  if (BROWSER_LOG_STREAM) hookConsoleToWebSocket(); // off by default: server logs (payloads, device info) must not go to every browser
  connectMqtt();
  await connectDB();
  try {
    require("./services/credentialCrypto").loadKey();
  } catch (err) {
    console.warn(`⚠️  ${err.message} (Settings > Tenant Keys stays unusable until it is set)`);
  }
  try {
    await ensureSensorDataRetention(SENSOR_DATA_RETENTION_DAYS);
  } catch (err) {
    console.error("❌ Retention error:", err.message);
  }
  try {
    if (!AUTH_DISABLED) await require("./services/passwordReset.instance").loadOverride();   // password set through Forgot password
  } catch (err) {
    console.error("❌ Could not load the saved password:", err.message);
  }
  try {
    await require("./services/chirpstackSettings").load();   // the ChirpStack connection saved in Settings > ChirpStack (empty fields use .env)
  } catch (err) {
    console.error("❌ Could not load the saved ChirpStack settings (using .env):", err.message);
  }
  await loadDeviceNames();

  server.on("error", (err) => {
    console.error(err.code === "EADDRINUSE" ? `❌ Port ${PORT} is already in use. Stop the other program or set PORT in .env.` : `❌ Server error: ${err.message}`);
    process.exit(1);
  });
  server.listen(PORT, () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
    require("./services/chirpstack.service").startKeepWarm();   // lists, connection check and tenant kept in memory, so the screens never wait for ChirpStack
  });
}

// ─── Graceful shutdown ───────────────────────────────────
let stopping = false;
const shutdown = (code = 0) => {
  if (stopping) return;   // a second Ctrl+C or SIGTERM while already stopping
  stopping = true;
  console.log("\n🛑 Shutting down...");
  // open browser connections (WebSocket, frame streams) keep server.close() waiting, so leave after 5 seconds whatever happens
  setTimeout(() => process.exit(code), 5000).unref();
  stopRetention();
  closeWebSocket();
  // the broker is left on its own: a broker that is down never calls back, and it must not hold up the stop
  disconnectMqtt(() => {});
  server.close(() => {
    closeDB().catch(() => {}).finally(() => process.exit(code));
  });
  if (server.closeIdleConnections) server.closeIdleConnections();
};
process.on("unhandledRejection", (err) => console.error("❌ Unhandled rejection:", err && err.stack ? err.stack : err));
// A programming error that nobody caught leaves the process in an unknown state: log it and stop, so the process manager
// (systemd, pm2, Docker restart policy) starts a clean one, instead of running on half broken.
process.on("uncaughtException", (err) => {
  console.error("❌ Uncaught exception:", err && err.stack ? err.stack : err);
  shutdown(1);
});
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

start().catch((err) => {
  console.error("❌ The server could not start:", err && err.stack ? err.stack : err);
  process.exit(1);
});
