const express = require("express");
const c = require("../controllers/downlink.controller");

const { validateEntityId, UUID } = require("../utils/ids");

const router = express.Router();
router.param("id", validateEntityId);

router.get("/", c.getDownlinks);
router.post("/", c.sendDownlink);
router.delete("/message/:messageId", (req, res, next) => (UUID.test(req.params.messageId) ? next() : res.status(400).json({ error: "Invalid message id (expected a UUID)" })), c.deleteMessage);
router.delete("/:id", c.deleteDownlink);

module.exports = router;
