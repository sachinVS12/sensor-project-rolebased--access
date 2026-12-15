const express = require("express");
const c = require("../controllers/topology.controller");

const router = express.Router();
router.get("/:tenantId", c.getTopology);
router.put("/:tenantId", c.putTopology);
router.get("/:tenantId/tree", c.getTree);

module.exports = router;
