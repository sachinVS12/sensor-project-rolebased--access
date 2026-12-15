const express = require("express");
const c = require("../controllers/preferences.controller");

const router = express.Router();

// the settings of the signed-in user (needs the login session, like every /api route outside /api/auth)
router.get("/", c.getPreferences);
router.put("/", c.setPreferences);

module.exports = router;
