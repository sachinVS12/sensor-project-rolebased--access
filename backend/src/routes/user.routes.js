const express = require("express");
const c = require("../controllers/user.controller");
const { validateEntityId } = require("../utils/ids");

const router = express.Router();
router.param("id", validateEntityId);

router.get("/", c.getUsers);
router.post("/", c.createUser);
router.get("/:id", c.getUser);
router.put("/:id", c.updateUser);
router.delete("/:id", c.deleteUser);

module.exports = router;
