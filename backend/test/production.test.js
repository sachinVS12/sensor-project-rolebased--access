// Production fixes: logout ends the session on the server, async route errors answer 500, production refuses unsafe settings.
// No database or broker needed. Run: node test/production.test.js
const assert = require("assert");
const { spawnSync } = require("child_process");
const path = require("path");
const http = require("http");
const { createAuth, COOKIE_NAME } = require("../src/services/auth.service.js");

(async () => {
  // ---- logout revokes the token (a copied cookie stops working)
  const auth = createAuth({ username: "admin", password: "pw-123456", secret: "s", sessionHours: 1 });
  const token = auth.createToken("admin");
  const headers = { cookie: `${COOKIE_NAME}=${token}` };
  assert.ok(auth.sessionFromHeaders(headers), "valid before logout");
  assert.strictEqual(auth.revokeFromHeaders(headers), true);
  assert.strictEqual(auth.sessionFromHeaders(headers), null, "refused after logout");
  assert.ok(auth.verifyToken(auth.createToken("admin", Date.now() + 1)), "a new login still works");
  assert.strictEqual(auth.revokeFromHeaders({ cookie: "" }), false, "logout without a cookie is harmless");

  // ---- async errors reach the error handler (no hanging request)
  require("../src/middleware/asyncErrors");
  const express = require("express");
  const { errorHandler } = require("../src/middleware/security");
  const app = express();
  app.get("/boom", async () => { throw new Error("database down"); });
  app.use(errorHandler);
  const server = app.listen(0);
  const port = server.address().port;
  const origError = console.error; console.error = () => {};
  const reply = await new Promise((resolve, reject) => {
    const req = http.get({ port, path: "/boom", timeout: 2000 }, (res) => {
      let body = ""; res.on("data", (c) => { body += c; }); res.on("end", () => resolve({ code: res.statusCode, body }));
    });
    req.on("timeout", () => { req.destroy(); reject(new Error("the request hung")); });
    req.on("error", reject);
  });
  console.error = origError;
  server.close();
  assert.strictEqual(reply.code, 500);
  assert.deepStrictEqual(JSON.parse(reply.body), { error: "Internal server error" }, "no internals in the answer");

  // ---- NODE_ENV=production refuses AUTH_DISABLED and a missing / short AUTH_SECRET
  const run = (env) => spawnSync(process.execPath, ["-e", "require('./src/config/env')"], {
    cwd: path.join(__dirname, ".."),
    env: { PATH: process.env.PATH, DOTENV_CONFIG_PATH: "/nonexistent", MQTT_HOST: "mqtt://x", DATABASE_URL: "postgresql://x", ADMIN_USERNAME: "admin", ADMIN_PASSWORD: "pw-123456", ...env },
    encoding: "utf8",
  });
  // config/env.js reads backend/.env; values given here win over it (dotenv never overwrites), so the test does not depend on it
  assert.strictEqual(run({ NODE_ENV: "production", AUTH_SECRET: "short" }).status, 1, "short secret refused");
  assert.strictEqual(run({ NODE_ENV: "production", AUTH_DISABLED: "true", AUTH_SECRET: "x".repeat(40) }).status, 1, "no login refused");
  assert.strictEqual(run({ NODE_ENV: "production", AUTH_SECRET: "x".repeat(40) }).status, 0, "good production settings start");
  assert.strictEqual(run({ AUTH_SECRET: "" }).status, 0, "development still starts without a secret (warning only)");

  console.log("production: all checks passed");
})().catch((err) => { console.error(err); process.exit(1); });
