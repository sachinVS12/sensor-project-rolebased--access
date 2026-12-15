const crypto = require("crypto");
const { hashPassword, verifyHash } = require("./auth.service");

// Sign-in of the people of the Managers and Users pages. They log in with their e-mail and the password the admin gave them
// (stored only as a scrypt hash). The admin account itself is not here: it comes from .env (services/auth.service.js).
//
//   authenticate(email, password)  -> { role, id, username, name, v } or null
//   current(role, id)              -> { username, name, v } while the account exists, otherwise null (answers are kept CACHE_MS)
//   forget(role, id)               -> drops the kept answer (the admin edited or deleted that person)
//
// v is a fingerprint of the password hash: it goes into the session, so a changed password ends the old sessions.

const CACHE_MS = 15 * 1000;
const MODELS = { manager: () => require("../models/Manager"), user: () => require("../models/User") };
const kept = new Map();   // "role:id" -> { value, expires }

const fingerprint = (passwordHash) => crypto.createHash("sha256").update(String(passwordHash || "")).digest("hex").slice(0, 16);
const view = (role, row) => ({ role, id: String(row._id), username: String(row.email || "").toLowerCase(), name: row.fullName || "", v: fingerprint(row.passwordHash) });

// a wrong e-mail takes as long as a wrong password: a hash is always checked
let dummyHash = null;
const dummy = () => dummyHash || (dummyHash = hashPassword(crypto.randomBytes(12).toString("hex")));

async function authenticate(email, password) {
  const address = String(email || "").trim().toLowerCase();
  if (!address || typeof password !== "string" || !password) return null;
  const rows = [];
  for (const role of ["manager", "user"]) {
    const row = await MODELS[role]().findByEmail(address);
    if (row) rows.push([role, row]);
  }
  if (!rows.length) {
    verifyHash(password, dummy());
    return null;
  }
  for (const [role, row] of rows) {
    if (verifyHash(password, row.passwordHash)) return view(role, row);   // the same e-mail on both pages: the password tells which one
  }
  return null;
}

async function current(role, id, now = Date.now()) {
  if (!MODELS[role] || !id) return null;
  const key = `${role}:${id}`;
  const hit = kept.get(key);
  if (hit && hit.expires > now) return hit.value;
  let value = null;
  try {
    const row = await MODELS[role]().findById(id);
    value = row ? view(role, row) : null;
  } catch (err) {
    if (err && err.code === "22P02") value = null;   // not a valid id
    else throw err;
  }
  if (kept.size >= 500) kept.delete(kept.keys().next().value);
  kept.set(key, { value, expires: now + CACHE_MS });
  return value;
}

const forget = (role, id) => { kept.delete(`${role}:${id}`); };

module.exports = { authenticate, current, forget, fingerprint };
