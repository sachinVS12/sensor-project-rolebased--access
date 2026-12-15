// ID formats used by the API.
//   UUID (this dashboard)       -> devices (nodes), gateways, downlinks   (/api/nodes/:id, /api/gateways/:id, /api/downlinks/:id)
//   ChirpStack UUID             -> applications, device profiles          (/api/applications/:id, /api/device-profiles/:id)
//   DevEUI (16 hex)             -> the ID of a device on the LoRaWAN side (?devEui=...)
// Both kinds of UUID look the same; the two validators only differ in the message of the 400 reply.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ENTITY_ID = UUID;

// router.param("id", ...) handlers: a malformed ID is a 400, never a 500 from the database
const validateEntityId = (req, res, next, id) =>
  ENTITY_ID.test(id) ? next() : res.status(400).json({ error: "Invalid id (expected a UUID)" });

const validateUuid = (req, res, next, id) =>
  UUID.test(id) ? next() : res.status(400).json({ error: "Invalid id (expected a ChirpStack UUID)" });

module.exports = { ENTITY_ID, UUID, validateEntityId, validateUuid };
