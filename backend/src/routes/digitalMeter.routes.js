const express = require("express");
const c = require("../controllers/digitalMeter.controller");
const { validateEntityId } = require("../utils/ids");

const router = express.Router();
router.param("id", validateEntityId);

router.get("/", c.getMeters);
router.post("/", c.createMeter);
router.get("/:id", c.getMeter);
router.put("/:id", c.updateMeter);
router.delete("/:id", c.deleteMeter);

module.exports = router;
