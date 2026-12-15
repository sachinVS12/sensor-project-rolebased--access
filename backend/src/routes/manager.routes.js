const express = require("express");
const c = require("../controllers/manager.controller");
const { validateEntityId } = require("../utils/ids");

const router = express.Router();
router.param("id", validateEntityId);

router.get("/scopes", c.getScopes);   // before /:id
router.get("/", c.getManagers);
router.post("/", c.createManager);
router.get("/:id", c.getManager);
router.put("/:id", c.updateManager);
router.delete("/:id", c.deleteManager);

module.exports = router;
