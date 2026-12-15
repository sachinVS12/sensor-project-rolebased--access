// What a manager can be allowed to do. The Managers page (gear icon of a row) shows exactly this list, and the API
// (GET /api/managers/scopes) hands it to the browser, so the page and the server can never disagree.
//   feature  a page of the dashboard (plus "users", the managers themselves)
//   action   what the manager may do on it
const FEATURES = [
  { key: "dashboard", label: "Dashboard" },
  { key: "network", label: "Network" },
  { key: "companies", label: "Companies" },
  { key: "topology", label: "Topology" },
  { key: "gateway", label: "Gateway" },
  { key: "devices", label: "Device Creation" },
  { key: "deviceProfiles", label: "Device Profile" },
  { key: "applications", label: "Application" },
  { key: "tabular", label: "Tabular View" },
  { key: "graph", label: "Graph View" },
  { key: "downlink", label: "Downlink" },
  { key: "task", label: "Task" },
  { key: "analysis", label: "Analysis" },
  { key: "location", label: "Location" },
  { key: "settings", label: "Settings" },
  { key: "users", label: "Users" },
];
const ACTIONS = [
  { key: "view", label: "View" },
  { key: "create", label: "Create" },
  { key: "edit", label: "Edit" },
  { key: "delete", label: "Delete" },
  { key: "export", label: "Export" },
  { key: "configure", label: "Configure" },
];
const ASSIGN_ACCESS = ["all", "none"];   // all = every device and graph on the Assign page, none = no component

// Cleans the feature scopes sent by the browser: { feature: [actions] }. Unknown features / actions are an error,
// duplicates are dropped, a feature with no action is left out. -> { error } or { scopes }
function cleanScopes(input) {
  if (input === undefined || input === null) return { scopes: {} };
  if (typeof input !== "object" || Array.isArray(input)) return { error: "Feature scopes are not valid" };
  const features = new Set(FEATURES.map((f) => f.key));
  const actions = new Set(ACTIONS.map((a) => a.key));
  const scopes = {};
  for (const [feature, list] of Object.entries(input)) {
    if (!features.has(feature)) return { error: `Unknown feature "${String(feature).slice(0, 40)}"` };
    if (!Array.isArray(list)) return { error: "Feature scopes are not valid" };
    const bad = list.find((a) => !actions.has(a));
    if (bad !== undefined) return { error: `Unknown scope "${String(bad).slice(0, 40)}" for ${feature}` };
    const unique = ACTIONS.map((a) => a.key).filter((a) => list.includes(a));   // fixed order
    if (unique.length) scopes[feature] = unique;
  }
  return { scopes };
}

module.exports = { FEATURES, ACTIONS, ASSIGN_ACCESS, cleanScopes };
