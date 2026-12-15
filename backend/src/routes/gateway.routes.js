const express = require("express");
const c = require("../controllers/gateway.controller");

const { validateEntityId } = require("../utils/ids");

const router = express.Router();
router.param("id", validateEntityId);

router.get("/", c.getGateways);
router.post("/", c.createGateway);
router.get("/map", c.getGatewayMap); // before "/:id"
router.get("/:id", c.getGateway);
router.put("/:id", c.updateGateway);
router.put("/:id/location", c.setGatewayLocation);
router.delete("/:id", c.deleteGateway);

module.exports = router;
