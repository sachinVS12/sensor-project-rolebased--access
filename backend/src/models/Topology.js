const { query } = require("../config/db");
const { toDoc, defineTable } = require("../db/helpers");

// The drawing of the Topology page: boxes (Network / Group / Node) and the arrows between them (table topologies).
// One drawing per ChirpStack tenant: key is the tenant ID (lowercase UUID). The content is checked by services/topology.js before it is stored.
//   nodes: [{ id, type: "network"|"group"|"node", position: { x, y }, data: { label, tenantId } }]   (tenantId = the key of the row; the controller adds it)
//   edges: [{ id, source, target, sourceHandle, targetHandle }]
const table = defineTable("topologies", { columns: ["key", "nodes", "edges"], json: ["nodes", "edges"], timestamps: true });

module.exports = {
  findByKey: async (key) => toDoc((await query('SELECT * FROM topologies WHERE "key" = $1', [key])).rows[0]),
  // saves the drawing of a tenant (creates it the first time) and returns the saved row
  save: (key, nodes, edges) => table.upsert("key", { key, nodes, edges }),
};
