const crypto = require("crypto");
const { hashPassword, safeEqual } = require("./auth.service");

// Forgot password, in two steps:
//   1. the e-mailed LINK (random token, only its hash is stored)
//   2. a 6-digit CODE, e-mailed when the person opens the link and asks for it, entered together with the new password
// Both are needed to change the password. The link works for RESET_LINK_MINUTES, the code for 10 minutes and 5 tries.
const CODE_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const MAX_CODES = 3;
const RESEND_SECONDS = 60;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 128;

const sha256 = (v) => crypto.createHash("sha256").update(String(v)).digest("hex");
const fail = (status, message) => Object.assign(new Error(message), { status });
const INVALID_LINK = "This reset link is invalid or has expired. Please request a new one.";

function maskEmail(email) {
  const [name, domain] = String(email).split("@");
  return `${name.slice(0, 1)}${"*".repeat(Math.max(2, Math.min(6, name.length - 1)))}@${domain}`;
}

// deps: { auth, PasswordReset, Credential, mailer, config: { ADMIN_USERNAME, ADMIN_EMAIL, APP_URL, RESET_LINK_MINUTES }, now, randomToken, randomCode }
function createPasswordReset(deps) {
  const { auth, PasswordReset, Credential, mailer, config } = deps;
  const now = deps.now || (() => Date.now());
  const randomToken = deps.randomToken || (() => crypto.randomBytes(32).toString("hex"));
  const randomCode = deps.randomCode || (() => String(crypto.randomInt(0, 1000000)).padStart(6, "0"));
  const codeHash = (code, tokenHash) => sha256(`${code}:${tokenHash}`);

  const isReady = () => Boolean(config.ADMIN_EMAIL && config.APP_URL && mailer.configured);

  function assertReady() {
    if (!isReady()) throw fail(503, "Password reset by email is not set up. Ask the administrator to set ADMIN_EMAIL, APP_URL and the SMTP settings in backend/.env.");
  }

  async function findActive(token) {
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) throw fail(400, INVALID_LINK);
    const rec = await PasswordReset.findByTokenHash(sha256(token));
    if (!rec || new Date(rec.expiresAt).getTime() <= now()) throw fail(400, INVALID_LINK);
    return rec;
  }

  // Step 1: username or e-mail -> e-mail with the link. The answer is the same whether or not the account exists.
  async function requestLink(identifier) {
    assertReady();
    const id = String(identifier || "").trim().toLowerCase();
    if (!id) throw fail(400, "Enter your username or email");
    if (id.length > 200) throw fail(400, "Username or email is too long");
    const match = id === String(config.ADMIN_USERNAME).toLowerCase() || id === String(config.ADMIN_EMAIL).toLowerCase();
    if (!match) return;

    const token = randomToken();
    await PasswordReset.deleteAll();   // a new request cancels the older link
    await PasswordReset.create({ tokenHash: sha256(token), expiresAt: new Date(now() + config.RESET_LINK_MINUTES * 60000) });

    const link = `${config.APP_URL}/reset-password?token=${token}`;   // see backend/src/config/routes.js
    const minutes = config.RESET_LINK_MINUTES;
    try {
      await mailer.send({
        to: config.ADMIN_EMAIL,
        subject: "Reset your LoRaWAN Dashboard password",
        text: `Someone asked to reset the password of the LoRaWAN Dashboard.\n\nOpen this link to continue (valid for ${minutes} minutes):\n${link}\n\nYou will be asked for a verification code that is sent to this address.\nIf you did not ask for this, ignore this email: your password stays as it is.`,
        html: `<p>Someone asked to reset the password of the LoRaWAN Dashboard.</p><p><a href="${link}">Reset my password</a> (valid for ${minutes} minutes)</p><p>You will be asked for a verification code that is sent to this address.</p><p style="color:#64748b">If you did not ask for this, ignore this email: your password stays as it is.</p>`,
      });
    } catch (err) {
      console.error("❌ Could not send the password reset email:", err.message);   // the person still sees the same answer
    }
  }

  // Step 2a: link opened -> e-mail the 6-digit code
  async function sendCode(token) {
    assertReady();
    const rec = await findActive(token);
    const t = now();
    if (rec.codeSentAt && t - new Date(rec.codeSentAt).getTime() < RESEND_SECONDS * 1000) {
      const wait = Math.ceil((RESEND_SECONDS * 1000 - (t - new Date(rec.codeSentAt).getTime())) / 1000);
      throw fail(429, `Please wait ${wait} seconds before asking for another code.`);
    }
    if (rec.codesSent >= MAX_CODES) throw fail(429, "Too many codes were requested. Please request a new reset link.");

    const code = randomCode();
    await PasswordReset.update(rec._id, {
      codeHash: codeHash(code, rec.tokenHash),
      codeExpiresAt: new Date(t + CODE_MINUTES * 60000),
      codeSentAt: new Date(t),
      codesSent: (rec.codesSent || 0) + 1,
      attempts: 0,
    });

    try {
      await mailer.send({
        to: config.ADMIN_EMAIL,
        subject: "Your LoRaWAN Dashboard verification code",
        text: `Your verification code is ${code}\n\nIt is valid for ${CODE_MINUTES} minutes. Do not share it with anyone.`,
        html: `<p>Your verification code is</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p><p>It is valid for ${CODE_MINUTES} minutes. Do not share it with anyone.</p>`,
      });
    } catch (err) {
      console.error("❌ Could not send the verification code email:", err.message);
      throw fail(502, "Could not send the verification code email. Please try again.");
    }
    return { sentTo: maskEmail(config.ADMIN_EMAIL), resendSeconds: RESEND_SECONDS, expiresMinutes: CODE_MINUTES };
  }

  // Step 2b: link + code + new password -> the password is changed
  async function confirm({ token, code, password }) {
    assertReady();
    if (typeof password !== "string" || password.length < MIN_PASSWORD) throw fail(400, `The new password must be at least ${MIN_PASSWORD} characters`);
    if (password.length > MAX_PASSWORD) throw fail(400, `The new password must be at most ${MAX_PASSWORD} characters`);
    if (typeof code !== "string" || !/^\d{6}$/.test(code.trim())) throw fail(400, "Enter the 6-digit code from the email");

    const rec = await findActive(token);
    if (!rec.codeHash || !rec.codeExpiresAt || new Date(rec.codeExpiresAt).getTime() <= now()) {
      throw fail(400, "The code has expired or was not requested. Ask for a new code.");
    }
    if (!safeEqual(codeHash(code.trim(), rec.tokenHash), rec.codeHash)) {
      const attempts = (rec.attempts || 0) + 1;
      if (attempts >= MAX_ATTEMPTS) {
        await PasswordReset.deleteAll();
        throw fail(400, "Too many wrong codes. Please request a new reset link.");
      }
      await PasswordReset.update(rec._id, { attempts });
      throw fail(400, `Incorrect code. ${MAX_ATTEMPTS - attempts} ${MAX_ATTEMPTS - attempts === 1 ? "try" : "tries"} left.`);
    }

    const t = now();
    const hash = hashPassword(password);
    await Credential.save("admin", hash, new Date(t));
    auth.setPasswordHash(hash, t);
    await PasswordReset.deleteAll();
    console.log("🔑 Dashboard password changed through Forgot password");

    mailer.send({
      to: config.ADMIN_EMAIL,
      subject: "Your LoRaWAN Dashboard password was changed",
      text: "The password of the LoRaWAN Dashboard was just changed. If this was not you, contact the administrator now.",
      html: "<p>The password of the LoRaWAN Dashboard was just changed.</p><p>If this was not you, contact the administrator now.</p>",
    }).catch((err) => console.error("❌ Could not send the password changed email:", err.message));
  }

  // on startup: a password set through Forgot password replaces the one from .env
  async function loadOverride() {
    const c = await Credential.findByKey("admin");
    if (c && c.passwordHash) {
      auth.setPasswordHash(c.passwordHash, new Date(c.changedAt).getTime());
      console.log("🔑 Using the password set through Forgot password");
    }
  }

  return { isReady, requestLink, sendCode, confirm, loadOverride };
}

module.exports = { createPasswordReset, maskEmail, CODE_MINUTES, MAX_ATTEMPTS };
