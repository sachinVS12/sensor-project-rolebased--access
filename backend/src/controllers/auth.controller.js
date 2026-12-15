const { auth, AUTH_DISABLED } = require("../services/auth.instance");
const accounts = require("../services/accounts");

const isSecure = (req) => req.secure || req.headers["x-forwarded-proto"] === "https" || process.env.COOKIE_SECURE === "true";

// POST /api/auth/login   Body: { username, password }
// The admin signs in with the username of .env (answered at once). A manager or user (Managers / Users pages) signs in with
// their e-mail (looked up in the database, so that answer comes a moment later). -> { user: { username, role, name } }
const startSession = (req, res, token, user) => {
  res.setHeader("Set-Cookie", auth.sessionCookie(token, { secure: isSecure(req) }));
  res.json({ user });
};

const login = (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== "string" || typeof password !== "string" || !username || !password) {
    return res.status(400).json({ error: "Enter your username and password" });
  }
  if (username.length > 200 || password.length > 1000) return res.status(400).json({ error: "Username or password is too long" });

  if (AUTH_DISABLED || auth.checkCredentials(username, password)) {
    return startSession(req, res, auth.createToken(username), { username, role: "admin" });
  }
  const refuse = () => {
    console.warn(`⚠️  Failed login for "${username.slice(0, 50).replace(/[^\w.@-]/g, "?")}" from ${req.ip}`);
    return res.status(401).json({ error: "Invalid username or password" });
  };
  if (!username.includes("@")) return refuse();   // managers and users sign in with an e-mail: nothing to look up
  return accounts.authenticate(username, password).then((account) => {
    if (!account) return refuse();
    startSession(req, res, auth.createToken(account.username, Date.now(), { role: account.role, id: account.id, v: account.v }),
      { username: account.username, role: account.role, name: account.name });
  });
};

// GET /api/auth/me  -> the logged in user, or 401
const me = (req, res) => {
  if (AUTH_DISABLED) return res.json({ user: { username: "dev", role: "admin" }, authDisabled: true });
  const session = auth.sessionFromHeaders(req.headers);
  if (!session) return res.status(401).json({ error: "Not logged in" });
  if (session.role === "admin") return res.json({ user: { username: session.username, role: "admin" } });
  // a manager / user: the person must still exist and still have the password of this session
  return accounts.current(session.role, session.id).then((account) => {
    if (!account || account.v !== session.v) return res.status(401).json({ error: "Not logged in" });
    res.json({ user: { username: account.username, role: account.role, name: account.name } });
  });
};

// POST /api/auth/logout
const logout = (req, res) => {
  if (!AUTH_DISABLED) auth.revokeFromHeaders(req.headers);   // the session ends on the server too, not only in this browser
  res.setHeader("Set-Cookie", auth.clearCookie({ secure: isSecure(req) }));
  res.json({ message: "Logged out" });
};

// ── Forgot password (link by email, then a code by email) ──
// The service is loaded when first used, so login keeps working even if mail settings are missing.
const resetService = () => require("../services/passwordReset.instance");
const sendReset = (res, err) => {
  if (err && err.status) return res.status(err.status).json({ error: err.message });
  console.error("❌ Forgot password error:", err && err.message);
  res.status(500).json({ error: "Something went wrong. Please try again." });
};

// POST /api/auth/forgot   Body: { identifier }  (username or email) -> always the same answer
const forgotPassword = async (req, res) => {
  if (AUTH_DISABLED) return res.status(400).json({ error: "Login is turned off (AUTH_DISABLED=true)" });
  try {
    await resetService().requestLink((req.body || {}).identifier);
    res.json({ message: "If that account exists, a reset link was sent to its email address." });
  } catch (err) {
    sendReset(res, err);
  }
};

// POST /api/auth/reset/code   Body: { token } -> emails the 6-digit code
const resetSendCode = async (req, res) => {
  if (AUTH_DISABLED) return res.status(400).json({ error: "Login is turned off (AUTH_DISABLED=true)" });
  try {
    res.json(await resetService().sendCode((req.body || {}).token));
  } catch (err) {
    sendReset(res, err);
  }
};

// POST /api/auth/reset   Body: { token, code, password }
const resetPassword = async (req, res) => {
  if (AUTH_DISABLED) return res.status(400).json({ error: "Login is turned off (AUTH_DISABLED=true)" });
  try {
    const { token, code, password } = req.body || {};
    await resetService().confirm({ token, code, password });
    res.json({ message: "Password changed. You can sign in now." });
  } catch (err) {
    sendReset(res, err);
  }
};

module.exports = { login, me, logout, forgotPassword, resetSendCode, resetPassword };
