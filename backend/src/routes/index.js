const express = require("express");

const router = express.Router();

router.use("/nodes", require("./node.routes"));
router.use("/gateways", require("./gateway.routes"));
router.use("/downlinks", require("./downlink.routes"));
router.use("/feed-data", require("./feedData.routes"));
router.use("/chirpstack", require("./chirpstack.routes"));
router.use("/device-profiles", require("./deviceProfile.routes"));
router.use("/applications", require("./application.routes"));
router.use("/dashboard", require("./dashboard.routes"));
router.use("/analysis", require("./analysis.routes"));
router.use("/preferences", require("./preferences.routes"));
router.use("/profile", require("./profile.routes"));
router.use("/backup", require("./backup.routes"));
router.use("/settings/tenant-credentials", require("./tenantCredentials.routes"));   // before /settings
router.use("/settings", require("./chirpstackSettings.routes"));
router.use("/tenants", require("./tenant.routes"));
router.use("/companies", require("./company.routes"));
<<<<<<< HEAD
router.use("/digital-meters", require("./digitalMeter.routes"));   // admin only (not in config/rolePermissions.js)
=======
>>>>>>> origin/main
router.use("/managers", require("./manager.routes"));
router.use("/users", require("./user.routes"));
router.use("/geo", require("./geo.routes"));
router.use("/network", require("./network.routes"));
router.use("/topology", require("./topology.routes"));
router.use("/", require("./sensorData.routes")); // GET /api/latest

module.exports = router;
