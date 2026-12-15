const UserPreference = require("../models/UserPreference");

// A theme id is a short slug such as "midnight-dark". The list of themes lives in the frontend (utils/themes.js),
// so the server only checks the shape; an id the UI does not know falls back to the default theme there.
const THEME_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// the user of this session (with AUTH_DISABLED=true there is no session: the same "dev" user /api/auth/me reports)
// (a manager / user is stored as "manager:<e-mail>" / "user:<e-mail>", so nobody shares a theme with the admin or with the other role)
const usernameOf = (req) => {
  const u = req.user;
  if (!u || !u.username) return "dev";
  return u.role === "manager" || u.role === "user" ? `${u.role}:${u.username}` : u.username;
};

// GET /api/preferences  -> { theme }   (theme is null until the user has chosen one)
const getPreferences = async (req, res, next) => {
  try {
    const doc = await UserPreference.findByUsername(usernameOf(req));
    res.json({ theme: (doc && doc.theme) || null });
  } catch (err) {
    next(err);
  }
};

// PUT /api/preferences   Body: { theme }  -> { theme }
const setPreferences = async (req, res, next) => {
  const { theme } = req.body || {};
  if (typeof theme !== "string" || theme.length > 40 || !THEME_ID.test(theme)) {
    return res.status(400).json({ error: "Invalid theme" });
  }
  try {
    await UserPreference.save(usernameOf(req), { theme });
    res.json({ theme });
  } catch (err) {
    next(err);
  }
};

module.exports = { getPreferences, setPreferences, THEME_ID };
