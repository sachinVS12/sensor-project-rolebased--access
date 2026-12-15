// What a manager / user may call. Everything NOT listed here is for the admin only (deny by default), so a new route is
// closed to them until it is added here on purpose. The sidebar of a manager / user shows only Dashboard, Tabular View and
// Graph View; this list is what the SERVER lets them read for those three pages (it is never only hidden buttons).
//   [method, path below /api]
const LIMITED_ROLE_CALLS = [
  ["GET", "/dashboard"],     // Dashboard
  ["GET", "/nodes"],         // device list of the Tabular View and the Graph View (one device by id is for the admin)
  ["GET", "/latest"],        // last value of every device (Tabular View)
  ["GET", "/geo"],           // city shown beside the clock in the top bar
  ["GET", "/preferences"],   // the theme chosen by this person
  ["PUT", "/preferences"],
];

const clean = (p) => String(p || "/").toLowerCase().replace(/\/{2,}/g, "/").replace(/(.)\/+$/, "$1");

// role: "admin" | "manager" | "user"
function isAllowed(role, method, path) {
  if (role === "admin") return true;
  if (role !== "manager" && role !== "user") return false;
  const m = String(method || "").toUpperCase();
  const p = clean(path);
  return LIMITED_ROLE_CALLS.some(([am, ap]) => am === m && ap === p);
}

module.exports = { LIMITED_ROLE_CALLS, isAllowed };
