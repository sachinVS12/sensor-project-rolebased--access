const express = require("express");
const c = require("../controllers/geo.controller");

const router = express.Router();

// where the visitor is (needs the login session like every /api route outside /api/auth)
router.get("/", c.locate);

module.exports = router;
