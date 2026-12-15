const express = require("express");
const c = require("../controllers/tenantCredentials.controller");
const lock = require("../services/settingsLock.instance");
const { validateEntityId } = require("../utils/ids");

const router = express.Router();
router.param("id", validateEntityId);

// Mounted at /api/settings/tenant-credentials: below /api/settings the unlock cookie of the Settings lock is sent, and the
// whole router needs it (login + password typed in the last few minutes, checked here on the server).
router.use(lock.requireUnlock);

router.get("/", c.list);
router.post("/validate", c.validate);
router.post("/", c.create);
router.put("/:id", c.update);
router.post("/:id/validate", c.revalidate);
router.post("/:id/activate", c.activate);
router.get("/:id/token", c.reveal);
router.delete("/:id", c.remove);

module.exports = router;
