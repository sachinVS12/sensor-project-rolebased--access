const express = require("express");
const c = require("../controllers/backup.controller");

const router = express.Router();

// Settings > Database Backup (needs the login session, like every /api route outside /api/auth)
router.get("/summary", c.getSummary);
router.get("/download", c.downloadBackup);

module.exports = router;
