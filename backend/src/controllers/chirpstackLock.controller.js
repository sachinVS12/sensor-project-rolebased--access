const lock = require("../services/settingsLock.instance");
const { createFailureLimiter } = require("../services/settingsLock");

const limiter = createFailureLimiter({ max: 5, windowMs: 15 * 60 * 1000 }); // 5 wrong passwords per 15 minutes from one address

// The lock of Settings > ChirpStack (see services/settingsLock.js)
//   GET  /api/settings/chirpstack/lock     { required, separatePassword, minutes }: does the tab ask for a password, and which one
//   POST /api/settings/chirpstack/unlock   { password } -> opens it for a few minutes (a cookie), 401 for a wrong password
//   POST /api/settings/chirpstack/lock     closes it again at once
const isSecure = (req) => req.secure || req.headers["x-forwarded-proto"] === "https" || process.env.COOKIE_SECURE === "true";

const lockStatus = (req, res) => {
  res.json({ required: lock.required(), separatePassword: lock.separate(), minutes: lock.minutes });
};

const unlock = (req, res) => {
  if (!lock.required()) return res.json({ unlocked: true, expiresAt: null });
  const password = (req.body || {}).password;
  if (typeof password !== "string" || !password) return res.status(400).json({ error: "Enter the password" });
  if (password.length > 1000) return res.status(400).json({ error: "The password is too long" });
  const wait = limiter.blockedFor(req.ip);
  if (wait) {
    res.setHeader("Retry-After", String(wait));
    return res.status(429).json({ error: `Too many wrong passwords. Try again in ${Math.ceil(wait / 60)} minute${wait > 60 ? "s" : ""}.` });
  }
  if (!lock.check(password)) {
    limiter.fail(req.ip);
    console.warn(`⚠️  Wrong password for the ChirpStack settings from ${req.ip}`);
    return res.status(401).json({ error: "Wrong password" });
  }
  limiter.ok(req.ip);
  const { token, expiresAt } = lock.issue(req.user && req.user.username);
  res.setHeader("Set-Cookie", lock.cookie(token, { secure: isSecure(req) }));
  res.json({ unlocked: true, expiresAt: new Date(expiresAt).toISOString() });
};

const lockNow = (req, res) => {
  res.setHeader("Set-Cookie", lock.clearCookie({ secure: isSecure(req) }));
  res.json({ locked: true });
};

module.exports = { lockStatus, unlock, lockNow };
