// Addresses of the web UI. The UI is one page (index.html) that shows the right screen for the address,
// so the server answers index.html (200) for these and a real 404 for everything else.
//
// Keep in sync with frontend/src/utils/routes.js (frontend/test/routes.test.js checks that they match).

const PUBLIC_PATHS = ["/", "/login", "/forgot-password", "/reset-password"];
const ADMIN_BASE = "/admin";
const ADMIN_PAGES = [
  "/admin/dashboard",
  "/admin/network",
  "/admin/companies",
<<<<<<< HEAD
  "/admin/digital-meters",
=======
>>>>>>> origin/main
  "/admin/managers",
  "/admin/users",
  "/admin/topology",
  "/admin/gateway",
  "/admin/location",
  "/admin/device-creation",
  "/admin/device-profile",
  "/admin/application",
  "/admin/tabular-view",
  "/admin/graph-view",
  "/admin/downlink",
  "/admin/task",
  "/admin/analysis",
  "/admin/settings",
];
// A manager and a user have their own addresses with only four screens: /manager/dashboard, /manager/tabular-view, /manager/graph-view,
// /manager/settings (and the same under /user). The admin's addresses are not open to them.
const MANAGER_BASE = "/manager";
const USER_BASE = "/user";
const LIMITED_PAGES = ["/dashboard", "/tabular-view", "/graph-view", "/settings"];
const MANAGER_PAGES = LIMITED_PAGES.map((p) => MANAGER_BASE + p);
const USER_PAGES = LIMITED_PAGES.map((p) => USER_BASE + p);
const PAYLOAD_PATH = /^\/(admin|manager|user)\/tabular-view\/[0-9a-f]{16}\/(history|latest)$/;
// the Add tenant / Edit tenant page of the Network page: /admin/network/tenant/new or /admin/network/tenant/<tenant UUID>
const TENANT_PATH = /^\/admin\/network\/tenant\/(new|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

// "/Admin/Task/" is the same address as "/admin/task"
function normalizePath(pathname) {
  const p = String(pathname || "/").toLowerCase().replace(/\/{2,}/g, "/").replace(/\/+$/, "");
  return p === "" ? "/" : p;
}

function isUiPath(pathname) {
  const p = normalizePath(pathname);
  return PUBLIC_PATHS.includes(p) || p === ADMIN_BASE || p === MANAGER_BASE || p === USER_BASE
    || ADMIN_PAGES.includes(p) || MANAGER_PAGES.includes(p) || USER_PAGES.includes(p) || PAYLOAD_PATH.test(p) || TENANT_PATH.test(p);
}

module.exports = { PUBLIC_PATHS, ADMIN_BASE, MANAGER_BASE, USER_BASE, ADMIN_PAGES, MANAGER_PAGES, USER_PAGES, PAYLOAD_PATH, TENANT_PATH, normalizePath, isUiPath };
