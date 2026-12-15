const crypto = require("crypto");

// Login for the dashboard: one user, a signed session cookie (no extra packages).
//   password   stored as a scrypt hash (ADMIN_PASSWORD_HASH, made with: npm run hash-password) or, for a quick start, plain (ADMIN_PASSWORD)
//   session    "payload.signature" token: payload = { u: username, exp }, signature = HMAC-SHA256 with AUTH_SECRET
//   cookie     HttpOnly (JavaScript cannot read it), SameSite=Strict, Secure on HTTPS
const COOKIE_NAME = "sensors_session";

// Who is signed in: "admin" (the one account of .env: sees everything) or a "manager" / "user" (rows of the Managers / Users
// pages: they log in with their e-mail and see only Dashboard, Tabular View and Graph View).
const ROLES = ["admin", "manager", "user"];

const sha256 = (v) => crypto.createHash("sha256").update(String(v)).digest();
// compares two strings in constant time (lengths are hidden by hashing both first)
const safeEqual = (a, b) => crypto.timingSafeEqual(sha256(a), sha256(b));

// ── password hashes: scrypt$N$r$p$salt$hash (base64) ─────
function hashPassword(password, { N = 16384, r = 8, p = 1 } = {}) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 32, { N, r, p });
  return `scrypt$${N}$${r}$${p}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

function verifyHash(password, stored) {
  const parts = String(stored).split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, N, r, p, salt, hash] = parts;
  try {
    const expected = Buffer.from(hash, "base64");
    const actual = crypto.scryptSync(String(password), Buffer.from(salt, "base64"), expected.length, { N: +N, r: +r, p: +p });
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function parseCookies(header) {
  const out = {};
  String(header || "")
    .split(";")
    .forEach((part) => {
      const i = part.indexOf("=");
      if (i < 0) return;
      const k = part.slice(0, i).trim();
      if (k) {
        try {
          out[k] = decodeURIComponent(part.slice(i + 1).trim());
        } catch {
          /* ignore a broken cookie */
        }
      }
    });
  return out;
}

// config: { username, password, passwordHash, secret, sessionHours }
function createAuth(config) {
  const secret = config.secret || crypto.randomBytes(32).toString("hex");
  const sessionMs = (config.sessionHours || 12) * 60 * 60 * 1000;

  let minIat = 0;   // sessions issued before this time are refused (set when the password is changed)
  // Signatures of sessions ended with Log out, kept until they would have expired anyway: a copied cookie stops working at logout
  // and not only after SESSION_HOURS. Kept in memory: a restart forgets the list (the tokens still expire on time).
  const revoked = new Map();   // signature -> exp
  const pruneRevoked = (now) => { for (const [sig, exp] of revoked) if (exp <= now) revoked.delete(sig); };

  const sign = (data) => crypto.createHmac("sha256", secret).update(data).digest("base64url");

  // claims (manager / user only): { role, id, v } = the role, the row id and a fingerprint of the password the person signed in with
  // (a changed password ends the session). A token without them is the admin's.
  function createToken(username, now = Date.now(), claims = {}) {
    const body = { u: username, iat: now, exp: now + sessionMs };
    if (claims.role && claims.role !== "admin") {
      if (!ROLES.includes(claims.role)) throw new Error(`Unknown role "${claims.role}"`);
      body.r = claims.role;
      body.i = String(claims.id || "");
      body.v = String(claims.v || "");
    }
    const payload = Buffer.from(JSON.stringify(body)).toString("base64url");
    return `${payload}.${sign(payload)}`;
  }

  // returns { username, role, id, v } for a valid, unexpired token, otherwise null
  function verifyToken(token, now = Date.now()) {
    if (typeof token !== "string") return null;
    const [payload, signature, extra] = token.split(".");
    if (!payload || !signature || extra !== undefined) return null;
    const expected = Buffer.from(sign(payload));
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
    if (revoked.has(signature)) return null;   // logged out
    try {
      const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
      if (!data || typeof data.u !== "string" || typeof data.exp !== "number" || data.exp <= now) return null;
      if ((typeof data.iat === "number" ? data.iat : 0) < minIat) return null;   // issued before the last password change
      const role = data.r === undefined ? "admin" : data.r;
      if (!ROLES.includes(role)) return null;
      if (role !== "admin" && (typeof data.i !== "string" || !data.i)) return null;
      return { username: data.u, role, id: role === "admin" ? null : data.i, v: role === "admin" ? null : String(data.v || "") };
    } catch {
      return null;
    }
  }

  // only the password (the current one, also after "forgot password"): used to unlock the ChirpStack settings
  function checkPassword(password) {
    if (config.passwordHash) return verifyHash(password ?? "", config.passwordHash);
    if (config.password) return safeEqual(password ?? "", config.password);
    return false;
  }

  // both parts are always checked, so a wrong username takes as long as a wrong password
  function checkCredentials(username, password) {
    const userOk = safeEqual(username ?? "", config.username ?? "");
    const passOk = checkPassword(password);
    return userOk && passOk;
  }

  function sessionFromHeaders(headers) {
    return verifyToken(parseCookies(headers && headers.cookie)[COOKIE_NAME]);
  }

  function sessionCookie(token, { secure = false } = {}) {
    return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(sessionMs / 1000)}${secure ? "; Secure" : ""}`;
  }

  function clearCookie({ secure = false } = {}) {
    return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? "; Secure" : ""}`;
  }

  // Log out: the token of this cookie is refused from now on (until it would have expired)
  function revokeToken(token, now = Date.now()) {
    const valid = verifyToken(token, now);
    if (!valid) return false;
    const [payload, signature] = token.split(".");
    let exp = now + sessionMs;
    try { exp = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")).exp; } catch { /* verified above */ }
    pruneRevoked(now);
    revoked.set(signature, exp);
    return true;
  }
  const revokeFromHeaders = (headers) => revokeToken(parseCookies(headers && headers.cookie)[COOKIE_NAME]);

  // the password was changed (forgot password): use the new hash and end every older session
  function setPasswordHash(hash, changedAt = Date.now()) {
    config.passwordHash = hash;
    config.password = "";
    minIat = Math.max(minIat, changedAt);
  }

  return { setPasswordHash, revokeToken, revokeFromHeaders, createToken, verifyToken, checkCredentials, checkPassword, sessionFromHeaders, sessionCookie, clearCookie };
}

module.exports = { COOKIE_NAME, ROLES, createAuth, hashPassword, verifyHash, parseCookies, safeEqual };
