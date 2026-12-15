const express = require("express");
const c = require("../controllers/chirpstackSettings.controller");
const lockController = require("../controllers/chirpstackLock.controller");
const lock = require("../services/settingsLock.instance");

const router = express.Router();

// Settings > ChirpStack (needs the login session, like every /api route outside /api/auth).
// The lock: the password must be typed before the settings can be read or changed (5 wrong passwords per 15 minutes from one address).
router.get("/chirpstack/lock", lockController.lockStatus);
router.post("/chirpstack/unlock", lockController.unlock);
router.post("/chirpstack/lock", lockController.lockNow);

router.get("/chirpstack", lock.requireUnlock, c.getSettings);
router.put("/chirpstack", lock.requireUnlock, c.saveSettings);
router.post("/chirpstack/test", lock.requireUnlock, c.testSettings);

module.exports = router;
