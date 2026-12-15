const express = require("express");
const c = require("../controllers/tenant.controller");
const { validateUuid } = require("../utils/ids");

const router = express.Router();
router.param("id", validateUuid);

router.get("/", c.getTenants);
router.post("/", c.createTenant);
router.get("/:id", c.getTenant);
router.put("/:id", c.updateTenant);
router.delete("/:id", c.deleteTenant);

module.exports = router;
