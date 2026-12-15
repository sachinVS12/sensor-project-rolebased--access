const Topology = require("../models/Topology");
const { sanitizeFlow, buildTree, tenantKey } = require("../services/topology");

// The Topology page keeps one drawing per tenant: /api/topology/:tenantId (the tenant IDs are listed by /api/tenants).
// A tenant without a drawing yet answers an empty one; the tenant is not looked up in ChirpStack, so a drawing can be made while ChirpStack is down.
// every box answers with the tenant it belongs to (drawings saved before this field existed get it here)
const withTenant = (nodes, key) => nodes.map((n) => ({ ...n, data: { ...(n.data || {}), tenantId: key } }));
const readFlow = async (key) => {
  const doc = await Topology.findByKey(key);
  return { nodes: withTenant((doc && doc.nodes) || [], key), edges: (doc && doc.edges) || [], updatedAt: (doc && doc.updatedAt) || null };
};

// the tenant of the address as a storage key, or the 400 reply
const keyOf = (req, res) => {
  const key = tenantKey(req.params.tenantId);
  if (!key) res.status(400).json({ error: "Invalid tenant ID" });
  return key;
};

// GET /api/topology/:tenantId  -> { tenantId, nodes, edges, updatedAt }   (an empty drawing until the first save)
const getTopology = async (req, res, next) => {
  const key = keyOf(req, res);
  if (!key) return undefined;
  try {
    res.json({ tenantId: key, ...(await readFlow(key)) });
  } catch (err) {
    next(err);
  }
};

// PUT /api/topology/:tenantId   Body: { nodes, edges }  -> { ok: true, tenantId, savedAt }
// 400 when the tenant ID is not a UUID or the body has no "nodes" / "edges" arrays, 422 { error, details: [...] } when a rule is broken.
const putTopology = async (req, res, next) => {
  const key = keyOf(req, res);
  if (!key) return undefined;
  const { value, errors, shape } = sanitizeFlow(req.body, key);
  if (!value) {
    return shape ? res.status(400).json({ error: errors[0] }) : res.status(422).json({ error: "Invalid topology", details: errors });
  }
  try {
    const doc = await Topology.save(key, value.nodes, value.edges);
    res.json({ ok: true, tenantId: key, savedAt: (doc && doc.updatedAt) || new Date().toISOString() });
  } catch (err) {
    next(err);
  }
};

// GET /api/topology/:tenantId/tree  -> [{ id, name, groups: [{ id, name, nodes: [{ id, name }] }] }]
const getTree = async (req, res, next) => {
  const key = keyOf(req, res);
  if (!key) return undefined;
  try {
    res.json(buildTree(await readFlow(key)));
  } catch (err) {
    next(err);
  }
};

module.exports = { getTopology, putTopology, getTree };
