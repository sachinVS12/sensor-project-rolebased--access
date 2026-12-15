const express = require("express");
const c = require("../controllers/company.controller");
const { validateEntityId } = require("../utils/ids");

const router = express.Router();
router.param("id", validateEntityId);

router.get("/", c.getCompanies);
router.post("/", c.createCompany);
router.get("/:id", c.getCompany);
router.put("/:id", c.updateCompany);
router.delete("/:id", c.deleteCompany);

module.exports = router;
