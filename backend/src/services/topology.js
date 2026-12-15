// Topology: the Network > Group > Node drawing of the Topology page (frontend/src/pages/TopologyPage.jsx).
// Pure functions (no database), so the rules are tested on their own: test/topology.test.js.
//
// The rules (the UI enforces the same ones, frontend/src/utils/topology.js, so the server never stores a drawing the editor would refuse):
//   Network ──▶ Group ──▶ Node
//   * a Network connects to many Groups, a Group to many Nodes
//   * a Group has exactly one Network above it, a Node belongs to exactly one Group

const KINDS = ["network", "group", "node"];
const LIMITS = { nodes: 500, edges: 1000, label: 100, id: 100, coordinate: 1e6, applications: 50 };

// A drawing belongs to one ChirpStack tenant: its ID is a UUID. -> the lowercase ID, or null when it is not one
const TENANT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tenantKey = (v) => (TENANT_ID.test(String(v || "").trim()) ? String(v).trim().toLowerCase() : null);

// The applications of a Group (data.applicationIds): ChirpStack application IDs (UUIDs) created from that Group's + button, so the eye of the
// Group lists only its own applications. Only a Group has them. -> a list of lowercase IDs, once each, or null when the list is not valid
function cleanApplicationIds(value) {
  if (!Array.isArray(value) || value.length > LIMITS.applications) return null;
  const out = [];
  for (const v of value) {
    const id = typeof v === "string" ? v.trim().toLowerCase() : "";
    if (!TENANT_ID.test(id)) return null;
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isId = (v) => typeof v === "string" && v.length > 0 && v.length <= LIMITS.id;
const isCoordinate = (v) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= LIMITS.coordinate;

// Checks a drawing { nodes, edges } and returns what may be stored: only the known fields, trimmed labels.
// tenant (optional): the tenant key of the drawing. Every box is then stored with data.tenantId = that tenant; a box that names
// ANOTHER tenant is refused, so a box can never end up in the drawing of a different tenant.
// -> { value: { nodes, edges }, errors: [] }   (value is null when there are errors)
function sanitizeFlow(body, tenant) {
  const errors = [];
  const fail = (msg) => { if (errors.length < 10) errors.push(msg); };

  const { nodes: rawNodes, edges: rawEdges } = body || {};
  if (!Array.isArray(rawNodes) || !Array.isArray(rawEdges)) return { value: null, errors: ['Body must contain "nodes" and "edges" arrays.'], shape: true };
  if (rawNodes.length > LIMITS.nodes) return { value: null, errors: [`At most ${LIMITS.nodes} boxes.`] };
  if (rawEdges.length > LIMITS.edges) return { value: null, errors: [`At most ${LIMITS.edges} arrows.`] };

  const nodes = [];
  const byId = new Map();
  for (const n of rawNodes) {
    if (!isObject(n) || !isId(n.id)) { fail("A box has no valid id."); continue; }
    if (byId.has(n.id)) { fail(`Box id "${n.id}" is used twice.`); continue; }
    if (!KINDS.includes(n.type)) { fail(`Unknown box type "${String(n.type).slice(0, 30)}" (${n.id}).`); continue; }
    const pos = n.position;
    if (!isObject(pos) || !isCoordinate(pos.x) || !isCoordinate(pos.y)) { fail(`Box ${n.id} has no valid position.`); continue; }
    const label = isObject(n.data) && typeof n.data.label === "string" ? n.data.label.trim() : "";
    if (!label) { fail(`Box ${n.id} needs a name.`); continue; }
    if (label.length > LIMITS.label) { fail(`A box name is at most ${LIMITS.label} characters.`); continue; }
    const own = isObject(n.data) && typeof n.data.tenantId === "string" ? n.data.tenantId.trim().toLowerCase() : "";
    if (tenant && own && own !== tenant) { fail(`Box ${n.id} belongs to another tenant.`); continue; }
    const data = tenant ? { label, tenantId: tenant } : { label };
    if (n.type === "group" && isObject(n.data) && n.data.applicationIds !== undefined) {
      const applicationIds = cleanApplicationIds(n.data.applicationIds);
      if (!applicationIds) { fail(`Group "${label}" has an invalid list of applications.`); continue; }
      if (applicationIds.length) data.applicationIds = applicationIds;
    }
    const node = { id: n.id, type: n.type, position: { x: pos.x, y: pos.y }, data };
    byId.set(node.id, node);
    nodes.push(node);
  }

  const edges = [];
  const edgeIds = new Set();
  const parents = new Map();
  for (const e of rawEdges) {
    if (!isObject(e) || !isId(e.id) || !isId(e.source) || !isId(e.target)) { fail("An arrow has no valid id, source or target."); continue; }
    if (edgeIds.has(e.id)) { fail(`Arrow id "${e.id}" is used twice.`); continue; }
    const s = byId.get(e.source);
    const t = byId.get(e.target);
    if (!s || !t) { fail(`Arrow ${e.id} points to a missing box.`); continue; }
    if (!((s.type === "network" && t.type === "group") || (s.type === "group" && t.type === "node"))) {
      fail(`Arrow ${e.id}: ${s.type} → ${t.type} is not allowed.`);
      continue;
    }
    if (parents.has(t.id)) { fail(`${t.type[0].toUpperCase()}${t.type.slice(1)} "${t.data.label}" has more than one parent.`); continue; }
    parents.set(t.id, s.id);
    edgeIds.add(e.id);
    const handle = (h) => (typeof h === "string" && h.length <= 20 ? h : null);
    edges.push({ id: e.id, source: e.source, target: e.target, sourceHandle: handle(e.sourceHandle), targetHandle: handle(e.targetHandle) });
  }

  return errors.length ? { value: null, errors } : { value: { nodes, edges }, errors: [] };
}

// Nested view: Network -> Groups -> Nodes (GET /api/topology/tree)
function buildTree({ nodes = [], edges = [] }) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const children = (id) => edges.filter((e) => e.source === id).map((e) => byId.get(e.target)).filter(Boolean);
  return nodes
    .filter((n) => n.type === "network")
    .map((net) => ({
      id: net.id,
      name: net.data && net.data.label,
      groups: children(net.id).map((g) => ({
        id: g.id,
        name: g.data && g.data.label,
        nodes: children(g.id).map((n) => ({ id: n.id, name: n.data && n.data.label })),
      })),
    }));
}

module.exports = { KINDS, LIMITS, TENANT_ID, tenantKey, sanitizeFlow, buildTree };
