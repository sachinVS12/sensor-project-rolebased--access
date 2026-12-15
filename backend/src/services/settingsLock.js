const crypto = require("crypto");
const { verifyHash, safeEqual, parseCookies } = require("./auth.service");

// The lock of Settings > ChirpStack. Somebody who is logged in must still type a password before the tenant, the API address or
// the token can be read or changed. It is checked HERE on the server (a locked screen alone could be skipped by calling the API).
//   password   CHIRPSTACK_TAB_PASSWORD_HASH / CHIRPSTACK_TAB_PASSWORD from .env if set, otherwise the admin login password
//   unlocked   a short-lived signed cookie (HttpOnly, SameSite=Strict, only sent to /api/settings), tied to the logged-in user
//   the cookie is signed with its own key, so a session cookie can never open the lock and an unlock cookie can never log anybody in
const COOKIE = "sensors_cs_unlock";
const PATH = "/api/settings";

// config: { auth, authDisabled, tabPassword, tabPasswordHash, secret, minutes }
function createSettingsLock(config) {
  const minutes = config.minutes > 0 ? config.minutes : 10;
  const ttlMs = minutes * 60 * 1000;
  const key = crypto.createHash("sha256").update(`settings-unlock:${config.secret}`).digest();
  const sign = (data) => crypto.createHmac("sha256", key).update(data).digest("base64url");

  const separate = () => !!(config.tabPasswordHash || config.tabPassword);
  // no login at all (development) and no tab password: nothing to ask
  const required = () => separate() || !config.authDisabled;

  function check(password) {
    const p = typeof password === "string" ? password : "";
    if (config.tabPasswordHash) return verifyHash(p, config.tabPasswordHash);
    if (config.tabPassword) return safeEqual(p, config.tabPassword);
    return config.auth.checkPassword(p);
  }

  function issue(username, now = Date.now()) {
    const payload = Buffer.from(JSON.stringify({ k: "cs", u: username || "", exp: now + ttlMs })).toString("base64url");
    return { token: `${payload}.${sign(payload)}`, expiresAt: now + ttlMs };
  }

  function verify(token, username, now = Date.now()) {
    if (typeof token !== "string") return false;
    const [payload, signature, extra] = token.split(".");
    if (!payload || !signature || extra !== undefined) return false;
    const expected = Buffer.from(sign(payload));
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return false;
    try {
      const d = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
      return !!d && d.k === "cs" && d.u === (username || "") && typeof d.exp === "number" && d.exp > now;
    } catch {
      return false;
    }
  }

  const cookie = (token, { secure = false } = {}) => `${COOKIE}=${token}; Path=${PATH}; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(ttlMs / 1000)}${secure ? "; Secure" : ""}`;
  const clearCookie = ({ secure = false } = {}) => `${COOKIE}=; Path=${PATH}; HttpOnly; SameSite=Strict; Max-Age=0${secure ? "; Secure" : ""}`;

  const isUnlocked = (req) => !required() || verify(parseCookies(req.headers && req.headers.cookie)[COOKIE], req.user && req.user.username);

  // for the routes that read or change the ChirpStack settings
  function requireUnlock(req, res, next) {
    if (isUnlocked(req)) return next();
    res.status(403).json({ error: "The ChirpStack settings are locked. Enter the password to open them.", locked: true });
  }

  return { COOKIE, minutes, separate, required, check, issue, verify, cookie, clearCookie, isUnlocked, requireUnlock };
}

// Guessing protection that counts only WRONG passwords (a right one clears the count), so an admin who opens the tab many times is
// never blocked, while a guesser gets `max` tries per `windowMs` from one address.
function createFailureLimiter({ max = 5, windowMs = 15 * 60 * 1000 } = {}) {
  const fails = new Map();
  return {
    // seconds to wait, or 0 when a try is allowed
    blockedFor(ip, now = Date.now()) {
      const f = fails.get(ip);
      if (!f || f.resetAt <= now) return 0;
      return f.count >= max ? Math.max(1, Math.ceil((f.resetAt - now) / 1000)) : 0;
    },
    fail(ip, now = Date.now()) {
      let f = fails.get(ip);
      if (!f || f.resetAt <= now) {
        f = { count: 0, resetAt: now + windowMs };
        fails.set(ip, f);
      }
      f.count++;
    },
    ok(ip) {
      fails.delete(ip);
    },
    size: () => fails.size,
  };
}

module.exports = { createSettingsLock, createFailureLimiter, COOKIE, PATH };
