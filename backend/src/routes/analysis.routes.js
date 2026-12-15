const express = require("express");
const c = require("../controllers/analysis.controller");

const router = express.Router();

router.get("/frames", c.streamFrames);   // live ChirpStack LoRaWAN frames (server-sent events)

module.exports = router;
