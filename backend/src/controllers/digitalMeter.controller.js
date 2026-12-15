const DigitalMeter = require("../models/DigitalMeter");
const { isUniqueViolation } = require("../db/helpers");

// Digital Meters page (admin only: a manager / user is refused by config/rolePermissions.js).
//   GET /api/digital-meters   POST /api/digital-meters   GET / PUT / DELETE /api/digital-meters/:id
//   body: { meterName, meterId, meterType?, location?, status?, notes? }
// The meter name and the meter ID (serial number) are each unique, ignoring upper / lower case: a second meter with the same
// one is refused with 409 { error, field: "meterName" | "meterId" }.
const METER_TYPES = ["Electricity", "Water", "Gas", "Other"];
const STATUSES = ["active", "inactive"];
const MAX = { meterName: 100, meterId: 50, location: 200, notes: 500 };
const NAME_TAKEN = "A meter with this name already exists";
const ID_TAKEN = "A meter with this meter ID already exists";
// the answer for a duplicate that PostgreSQL itself caught (a race between two saves)
const duplicateAnswer = (err) => (/meter_id/.test(err.constraint || "")
  ? { error: ID_TAKEN, field: "meterId" }
  : { error: NAME_TAKEN, field: "meterName" });

const text = (v) => (typeof v === "string" ? v.trim() : v === undefined || v === null ? "" : null);

// Checks the form body. -> { error } or the clean fields
function parseBody(b = {}) {
  const meterName = text(b.meterName);
  const meterId = text(b.meterId);
  const location = text(b.location);
  const notes = text(b.notes);
  if (meterName === null || meterId === null || location === null || notes === null) return { error: "Invalid value in the form" };
  if (!meterName) return { error: "Meter name is required" };
  if (meterName.length > MAX.meterName) return { error: `Meter name must be ${MAX.meterName} characters or fewer` };
  if (!meterId) return { error: "Meter ID is required" };
  if (meterId.length > MAX.meterId) return { error: `Meter ID must be ${MAX.meterId} characters or fewer` };
  if (location.length > MAX.location) return { error: `Location must be ${MAX.location} characters or fewer` };
  if (notes.length > MAX.notes) return { error: `Notes must be ${MAX.notes} characters or fewer` };
  const meterType = b.meterType === undefined || b.meterType === null || b.meterType === "" ? "Electricity" : b.meterType;
  if (!METER_TYPES.includes(meterType)) return { error: `Meter type must be one of: ${METER_TYPES.join(", ")}` };
  const status = b.status === undefined || b.status === null || b.status === "" ? "active" : b.status;
  if (!STATUSES.includes(status)) return { error: "Status must be active or inactive" };
  return { meterName, meterId, meterType, location, status, notes };
}

const getMeters = async (req, res) => {
  try {
    res.json(await DigitalMeter.list());
  } catch (err) {
    console.error("❌ Error fetching digital meters:", err.message);
    res.status(500).json({ error: "Failed to fetch digital meters" });
  }
};

const getMeter = async (req, res) => {
  try {
    const meter = await DigitalMeter.findById(req.params.id);
    if (!meter) return res.status(404).json({ error: "Meter not found" });
    res.json(meter);
  } catch (err) {
    console.error("❌ Error fetching digital meter:", err.message);
    res.status(500).json({ error: "Failed to fetch digital meter" });
  }
};

const createMeter = async (req, res) => {
  try {
    const body = parseBody(req.body);
    if (body.error) return res.status(400).json({ error: body.error });
    if (await DigitalMeter.findByName(body.meterName)) return res.status(409).json({ error: NAME_TAKEN, field: "meterName" });
    if (await DigitalMeter.findByMeterId(body.meterId)) return res.status(409).json({ error: ID_TAKEN, field: "meterId" });
    const meter = await DigitalMeter.create(body);
    console.log(`✅ Digital meter created: ${meter.meterName}`);
    res.status(201).json(meter);
  } catch (err) {
    if (isUniqueViolation(err)) return res.status(409).json(duplicateAnswer(err));
    console.error("❌ Error creating digital meter:", err.message);
    res.status(500).json({ error: "Failed to create digital meter" });
  }
};

const updateMeter = async (req, res) => {
  try {
    const body = parseBody(req.body);
    if (body.error) return res.status(400).json({ error: body.error });
    const existing = await DigitalMeter.findById(req.params.id);
    if (!existing) return res.status(404).json({ error: "Meter not found" });
    if (await DigitalMeter.findByName(body.meterName, req.params.id)) return res.status(409).json({ error: NAME_TAKEN, field: "meterName" });
    if (await DigitalMeter.findByMeterId(body.meterId, req.params.id)) return res.status(409).json({ error: ID_TAKEN, field: "meterId" });
    const meter = await DigitalMeter.update(req.params.id, body);
    if (!meter) return res.status(404).json({ error: "Meter not found" });
    console.log(`✅ Digital meter updated: ${meter.meterName}`);
    res.json(meter);
  } catch (err) {
    if (isUniqueViolation(err)) return res.status(409).json(duplicateAnswer(err));
    console.error("❌ Error updating digital meter:", err.message);
    res.status(500).json({ error: "Failed to update digital meter" });
  }
};

const deleteMeter = async (req, res) => {
  try {
    const deleted = await DigitalMeter.remove(req.params.id);
    if (!deleted) return res.status(404).json({ error: "Meter not found" });
    console.log(`✅ Digital meter deleted: ${req.params.id}`);
    res.json({ message: "Meter deleted successfully" });
  } catch (err) {
    console.error("❌ Error deleting digital meter:", err.message);
    res.status(500).json({ error: "Failed to delete digital meter" });
  }
};

module.exports = { getMeters, getMeter, createMeter, updateMeter, deleteMeter, parseBody, METER_TYPES, STATUSES };
