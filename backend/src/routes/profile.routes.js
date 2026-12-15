const express = require("express");
const c = require("../controllers/profile.controller");

const router = express.Router();

// the Admin Profile of the signed-in user (needs the login session, like every /api route outside /api/auth)
router.get("/", c.getProfile);
router.put("/", c.setProfile);

module.exports = router;
