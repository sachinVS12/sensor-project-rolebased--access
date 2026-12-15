const crypto = require("crypto");

// AES-256-GCM for the tenant API tokens stored in PostgreSQL (table tenant_credentials).
//   key      CREDENTIALS_ENCRYPTION_KEY in backend/.env: exactly 32 random bytes, written as 64 hex characters (or base64).
//            Make one with:  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
//            It is a DEDICATED key (not derived from AUTH_SECRET) and only ever lives in the server's environment.
//   format   v1:<iv>:<tag>:<ciphertext>   (base64 parts, a new random 12-byte IV for every encryption)
//   aad      the id of the row is bound to the ciphertext, so a token copied from one row to another no longer decrypts
// Losing or changing the key makes saved tokens unreadable: keep a copy of it with your other secrets.
class CredentialKeyError extends Error {
  constructor(message) {
    super(message);
    this.name = "CredentialKeyError";
  }
}

function loadKey(raw = process.env.CREDENTIALS_ENCRYPTION_KEY) {
  const v = String(raw || "").trim();
  if (!v) throw new CredentialKeyError("CREDENTIALS_ENCRYPTION_KEY is not set in backend/.env, so tenant API tokens cannot be saved or read.");
  const key = /^[0-9a-fA-F]{64}$/.test(v) ? Buffer.from(v, "hex") : Buffer.from(v, "base64");
  if (key.length !== 32) throw new CredentialKeyError("CREDENTIALS_ENCRYPTION_KEY must be 32 bytes: 64 hex characters (or 44 base64 characters).");
  return key;
}

const isConfigured = () => {
  try { loadKey(); return true; } catch { return false; }
};

function encrypt(plaintext, aad, key = loadKey()) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(String(aad), "utf8"));
  const enc = Buffer.concat([c.update(String(plaintext), "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(":");
}

// -> the text, or throws (wrong key, wrong row, or changed data: GCM refuses all three)
function decrypt(sealed, aad, key = loadKey()) {
  const p = String(sealed || "").split(":");
  if (p.length !== 4 || p[0] !== "v1") throw new Error("The saved token is in an unknown format");
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(p[1], "base64"));
    d.setAAD(Buffer.from(String(aad), "utf8"));
    d.setAuthTag(Buffer.from(p[2], "base64"));
    return Buffer.concat([d.update(Buffer.from(p[3], "base64")), d.final()]).toString("utf8");
  } catch {
    throw new Error("The saved token cannot be decrypted (the encryption key changed, or the data was altered). Enter the token again.");
  }
}

module.exports = { encrypt, decrypt, loadKey, isConfigured, CredentialKeyError };
