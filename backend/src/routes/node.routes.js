const express = require("express");
const c = require("../controllers/node.controller");

const { validateEntityId } = require("../utils/ids");

const router = express.Router();
router.param("id", validateEntityId);

router.get("/", c.getNodes);
router.post("/", c.createNode);
router.get("/:id", c.getNode);
router.put("/:id", c.updateNode);
router.patch("/:id/disabled", c.setNodeDisabled);
router.delete("/:id", c.deleteNode);

module.exports = router;
