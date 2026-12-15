const path = require("path");

// backend/ folder (where .env, certs/ live)
const rootDir = path.resolve(__dirname, "../..");
require("dotenv").config({ path: path.join(rootDir, ".env") });

const {
  MQTT_HOST,
  MQTT_USERNAME,
  MQTT_PASSWORD,
  MQTT_CA_CERT,
  DATABASE_URL,
  CHIRPSTACK_API_URL,
  CHIRPSTACK_API_TOKEN,
  CHIRPSTACK_TENANT_ID,
  CHIRPSTACK_DEVICE_PROFILE_ID,
} = process.env;

const AUTH_DISABLED = process.env.AUTH_DISABLED === "true";
const ADMIN_USERNAME = (process.env.ADMIN_USERNAME || "").trim();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const ADMIN_PASSWORD_HASH = (process.env.ADMIN_PASSWORD_HASH || "").trim();
if (!AUTH_DISABLED && (!ADMIN_USERNAME || (!ADMIN_PASSWORD && !ADMIN_PASSWORD_HASH))) {
  console.error("❌ Login is not set up. Add ADMIN_USERNAME and ADMIN_PASSWORD_HASH to .env (make the hash with: npm run hash-password).");
  console.error("   For development only you can set AUTH_DISABLED=true instead.");
  process.exit(1);
}

// NODE_ENV=production: settings that are only acceptable on a developer's computer stop the start instead of a warning
const PRODUCTION = process.env.NODE_ENV === "production";
if (PRODUCTION) {
  const fatal = [];
  if (AUTH_DISABLED) fatal.push("AUTH_DISABLED=true (the dashboard would have no login)");
  const secret = (process.env.AUTH_SECRET || "").trim();
  if (!AUTH_DISABLED && secret.length < 32) fatal.push("AUTH_SECRET is missing or shorter than 32 characters (make one: node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\")");
  if (fatal.length) {
    console.error(`❌ NODE_ENV=production, but:\n   - ${fatal.join("\n   - ")}\n   Fix backend/.env and start again.`);
    process.exit(1);
  }
}

if (!MQTT_HOST) {
  console.error("❌ MQTT_HOST is missing in .env");
  process.exit(1);
}
if (!DATABASE_URL) {
  console.error("❌ DATABASE_URL is missing in .env (example: postgresql://user:password@127.0.0.1:5432/sensors)");
  process.exit(1);
}

module.exports = {
  rootDir,
  PRODUCTION,
  PORT: process.env.PORT || 3000,
  MQTT_HOST,
  MQTT_USERNAME,
  MQTT_PASSWORD,
  MQTT_CA_CERT,
  DATABASE_URL,
  // ChirpStack sync (optional). Needs the chirpstack-rest-api proxy (default port 8090) and an API key.
  // When both URL and TOKEN are set, gateways/devices created here are also created in ChirpStack.
  CHIRPSTACK_API_URL: (CHIRPSTACK_API_URL || "").trim(),
  CHIRPSTACK_API_TOKEN: (CHIRPSTACK_API_TOKEN || "").trim(),
  CHIRPSTACK_GRPC_URL: (process.env.CHIRPSTACK_GRPC_URL || "").trim(),         // ChirpStack server (gRPC-web), for the Analysis page frames
  CHIRPSTACK_TENANT_ID: (CHIRPSTACK_TENANT_ID || "").trim(),                   // needed for gateways (auto-detected if empty)
  CHIRPSTACK_DEVICE_PROFILE_ID: (CHIRPSTACK_DEVICE_PROFILE_ID || "").trim(),   // default device profile for new devices
  // A gateway is "active" if it forwarded an uplink within this many minutes
  GATEWAY_ACTIVE_MINUTES: Number(process.env.GATEWAY_ACTIVE_MINUTES) || 15,
  // Login (see README "Login")
  AUTH_DISABLED,
  ADMIN_USERNAME,
  ADMIN_PASSWORD,
  ADMIN_PASSWORD_HASH,
  AUTH_SECRET: (process.env.AUTH_SECRET || "").trim(),                 // signs the session cookie; use a long random value
  SESSION_HOURS: Number(process.env.SESSION_HOURS) > 0 ? Number(process.env.SESSION_HOURS) : 12,
  // Settings > ChirpStack is locked: the password is asked every time the tab is opened. By default it is the admin password;
  // set CHIRPSTACK_TAB_PASSWORD_HASH (npm run hash-password) for a separate one that only the person who holds .env knows.
  CHIRPSTACK_TAB_PASSWORD_HASH: (process.env.CHIRPSTACK_TAB_PASSWORD_HASH || "").trim(),
  CHIRPSTACK_TAB_PASSWORD: process.env.CHIRPSTACK_TAB_PASSWORD || "",   // quick start only (plain text)
  CHIRPSTACK_UNLOCK_MINUTES: Number(process.env.CHIRPSTACK_UNLOCK_MINUTES) > 0 ? Number(process.env.CHIRPSTACK_UNLOCK_MINUTES) : 10,
  // Forgot password (see README \"Forgot password\"): reset link + verification code are sent by email
  ADMIN_EMAIL: (process.env.ADMIN_EMAIL || "").trim(),
  APP_URL: (process.env.APP_URL || "").trim().replace(/\/+$/, ""),   // public address of the dashboard, used in the reset link
  SMTP_HOST: (process.env.SMTP_HOST || "").trim(),
  SMTP_PORT: Number(process.env.SMTP_PORT) || 587,
  SMTP_SECURE: process.env.SMTP_SECURE === undefined ? Number(process.env.SMTP_PORT) === 465 : process.env.SMTP_SECURE === "true",
  SMTP_USER: (process.env.SMTP_USER || "").trim(),
  SMTP_PASS: process.env.SMTP_PASS || "",
  SMTP_FROM: (process.env.SMTP_FROM || process.env.SMTP_USER || "").trim(),
  RESET_LINK_MINUTES: Number(process.env.RESET_LINK_MINUTES) > 0 ? Number(process.env.RESET_LINK_MINUTES) : 15,
  // Hardening (see README "Production checklist")
  RATE_LIMIT_PER_MINUTE: process.env.RATE_LIMIT_PER_MINUTE === undefined ? 600 : Number(process.env.RATE_LIMIT_PER_MINUTE) || 0, // 0 = off
  TRUST_PROXY: (process.env.TRUST_PROXY || "").trim(),                 // e.g. 1 when behind nginx / a load balancer
  JSON_BODY_LIMIT: (process.env.JSON_BODY_LIMIT || "2mb").trim(),
  ALLOWED_ORIGINS: (process.env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean), // extra browser origins for the WebSocket
  BROWSER_LOG_STREAM: process.env.BROWSER_LOG_STREAM === "true",       // stream server logs to the browser log panel (off by default)
  // Uplinks older than this many days are deleted automatically (0 = keep forever)
  SENSOR_DATA_RETENTION_DAYS: Math.max(0, Number(process.env.SENSOR_DATA_RETENTION_DAYS) || 0),
  // Built frontend (frontend/dist). Served by the backend only if it exists.
  FRONTEND_DIST: path.resolve(rootDir, "../frontend/dist"),
};
