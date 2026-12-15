const crypto = require("crypto");
const { AUTH_DISABLED, AUTH_SECRET, CHIRPSTACK_TAB_PASSWORD, CHIRPSTACK_TAB_PASSWORD_HASH, CHIRPSTACK_UNLOCK_MINUTES } = require("../config/env");
const { auth } = require("./auth.instance");
const { createSettingsLock } = require("./settingsLock");

if (CHIRPSTACK_TAB_PASSWORD && !CHIRPSTACK_TAB_PASSWORD_HASH) {
  if (CHIRPSTACK_TAB_PASSWORD.length < 8) console.warn("⚠️  CHIRPSTACK_TAB_PASSWORD is shorter than 8 characters. Use a longer one.");
  console.warn("⚠️  CHIRPSTACK_TAB_PASSWORD is stored as plain text in .env. Use CHIRPSTACK_TAB_PASSWORD_HASH instead (npm run hash-password).");
}

// The one lock of this server (see settingsLock.js).
module.exports = createSettingsLock({
  auth,
  authDisabled: AUTH_DISABLED,
  tabPassword: CHIRPSTACK_TAB_PASSWORD,
  tabPasswordHash: CHIRPSTACK_TAB_PASSWORD_HASH,
  secret: AUTH_SECRET || crypto.randomBytes(32).toString("hex"),
  minutes: CHIRPSTACK_UNLOCK_MINUTES,
});
