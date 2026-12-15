const { isAllowedOrigin } = require("../services/websocket.service");
const { isAllowed } = require("../config/rolePermissions");

// Every /api route except /api/auth needs a valid session (cookie). authDisabled = AUTH_DISABLED=true (development only).
// A manager / user session is also checked against the Managers / Users page: a deleted person, or one whose password was
// changed, is signed out (accounts = services/accounts.js; without it such a session is refused).
function createRequireAuth(auth, { authDisabled = false, accounts = null } = {}) {
  return function requireAuth(req, res, next) {
    if (authDisabled) return next();
    const session = auth.sessionFromHeaders(req.headers);
    if (!session) return res.status(401).json({ error: "Not logged in" });
    if (session.role === "admin") {
      req.user = session;
      return next();
    }
    // a manager / user: the person must still exist and still have the password of this session (a short-lived lookup)
    if (!accounts) return res.status(401).json({ error: "Not logged in" });
    return accounts.current(session.role, session.id).then((account) => {
      if (!account || account.v !== session.v) return res.status(401).json({ error: "Not logged in" });
      session.name = account.name;
      req.user = session;
      next();
    });
  };
}

// After the login check: the admin may call everything, a manager / user only what rolePermissions.js lists.
function requireRoleAccess(req, res, next) {
  const role = (req.user && req.user.role) || "admin";   // no req.user = AUTH_DISABLED (development)
  if (isAllowed(role, req.method, req.path)) return next();
  res.status(403).json({ error: "Your account does not have access to this" });
}

// Cross-site request protection for changes (POST / PUT / PATCH / DELETE): the cookie is SameSite=Strict already,
// and a browser also sends the Origin of the page that made the request, which must be this site (or an allowed one).
function originGuard(req, res, next) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
  const origin = req.headers.origin;
  if (origin && !isAllowedOrigin(origin, req.headers.host)) {
    return res.status(403).json({ error: "Request from an unknown origin was refused" });
  }
  next();
}

module.exports = { createRequireAuth, requireRoleAccess, originGuard };
