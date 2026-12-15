const Gateway = require("../models/Gateway");
const Node = require("../models/Node");
const chirpstack = require("../services/chirpstack.service");
const { EUI_REGEX } = require("../utils/eui");
const { REGIONS } = require("../utils/regions");
const { isUniqueViolation } = require("../db/helpers");

// undefined = not sent, "" = no region, otherwise one of REGIONS (upper-cased)
const parseRegion = (v) => (typeof v === "string" ? v.trim().toUpperCase() : undefined);
// a ChirpStack error -> the HTTP status of our answer (400 bad input, 409 conflict there, 502 anything else)
const csStatus = (err) => (err.status === 400 ? 400 : err.alreadyExists || err.status === 409 ? 409 : 502);
const REGION_ERROR = `Region ID must be one of: ${REGIONS.join(", ")}`;

// When ChirpStack sync is on (CHIRPSTACK_API_URL + CHIRPSTACK_API_TOKEN) the gateway is created in ChirpStack first.
const createGateway = async (req, res) => {
  let createdInChirpstack = false;
  let eui = "";
  try {
    const { gatewayEui, destinationIp, port, mode } = req.body;
    const gatewayName = String(req.body.gatewayName ?? "").trim(); // trimmed once: used for the duplicate check, ChirpStack and the database
    const regionId = parseRegion(req.body.regionId);
    if (regionId && !REGIONS.includes(regionId)) return res.status(400).json({ error: REGION_ERROR });

    if (!gatewayName || !gatewayEui || !destinationIp || !port || !mode) {
      return res.status(400).json({ error: "All fields are required" });
    }
    eui = String(gatewayEui).trim().toLowerCase();

    const exists = await Gateway.findByEuiOrName(eui, gatewayName);
    if (exists) return res.status(409).json({ error: "Gateway name or EUI already exists" });

    let cs = { enabled: chirpstack.isEnabled() };
    if (cs.enabled) {
      if (!EUI_REGEX.test(eui)) {
        return res.status(400).json({ error: "Gateway EUI must be 16 hex characters" });
      }
      try {
        const r = await chirpstack.createGateway({ gatewayEui: eui, gatewayName, regionId });
        createdInChirpstack = r.created;
        cs = { enabled: true, ...r };
        console.log(
          r.created
            ? `✅ Gateway created in ChirpStack: ${gatewayName} (${eui})`
            : `ℹ️  Gateway already exists in ChirpStack: ${eui}`
        );
      } catch (err) {
        console.error("❌ ChirpStack gateway error:", err.message);
        return res.status(csStatus(err)).json({ error: `ChirpStack: ${err.message}` });
      }
    }

    const newGateway = await Gateway.create({
      gatewayName,
      gatewayEui: eui,
      destinationIp,
      port,
      mode,
      regionId: regionId || "",
    });
    console.log(`✅ Gateway created: ${gatewayName} (${eui})`);
    res.status(201).json({ message: "Gateway created successfully", gateway: newGateway, chirpstack: cs });
  } catch (err) {
    if (createdInChirpstack) {
      chirpstack.deleteGateway(eui).catch((e) => console.error("⚠️  Could not undo ChirpStack gateway:", e.message));
    }
    console.error("❌ Error creating gateway:", err.message);
    if (isUniqueViolation(err)) {
      return res.status(409).json({ error: "Gateway name or EUI already exists" });
    }
    res.status(500).json({ error: "Failed to create gateway" });
  }
};

const getGateways = async (req, res) => {
  try {
    const gateways = await Gateway.list();
    res.json(gateways);
  } catch (err) {
    console.error("❌ Error fetching gateways:", err.message);
    res.status(500).json({ error: "Failed to fetch gateways" });
  }
};

// GET /api/gateways/:id
const getGateway = async (req, res) => {
  try {
    const gateway = await Gateway.findById(req.params.id);
    if (!gateway) return res.status(404).json({ error: "Gateway not found" });
    res.json(gateway);
  } catch (err) {
    console.error("❌ Error fetching gateway:", err.message);
    res.status(500).json({ error: "Failed to fetch gateway" });
  }
};

// ChirpStack first: if it cannot be removed there, it stays here too (otherwise ChirpStack keeps a gateway the dashboard no longer shows).
const deleteGateway = async (req, res) => {
  try {
    const gw = await Gateway.findById(req.params.id);
    if (!gw) return res.status(404).json({ error: "Gateway not found" });

    // remove it from ChirpStack (a gateway that is already gone there is fine)
    const cs = { enabled: chirpstack.isEnabled() };
    if (cs.enabled) {
      try {
        await chirpstack.deleteGateway(String(gw.gatewayEui).trim().toLowerCase());
        cs.deleted = true;
      } catch (err) {
        if (!err.notFound) {
          console.error("❌ Could not delete gateway in ChirpStack:", err.message);
          return res.status(csStatus(err)).json({ error: `ChirpStack: ${err.message}. The gateway was not deleted.` });
        }
        cs.notFound = true;
      }
    }

    // devices that used this gateway keep working, they just have no gateway any more
    const unlinked = await Node.clearGateway(req.params.id);
    const deleted = await Gateway.remove(req.params.id);
    if (!deleted) return res.status(404).json({ error: "Gateway not found" });

    console.log(`✅ Gateway deleted: ${req.params.id}`);
    res.json({ message: "Gateway deleted successfully", nodesUnlinked: unlinked, chirpstack: cs });
  } catch (err) {
    console.error("❌ Error deleting gateway:", err.message);
    res.status(500).json({ error: "Failed to delete gateway" });
  }
};

// When ChirpStack sync is on the gateway is updated in ChirpStack first
// (if the EUI changed, the new gateway is created there and the old one removed).
const updateGateway = async (req, res) => {
  try {
    const { gatewayEui, destinationIp, port, mode } = req.body;
    const gatewayName = String(req.body.gatewayName ?? "").trim(); // trimmed once: used for the duplicate check, ChirpStack and the database
    const regionId = parseRegion(req.body.regionId);
    if (regionId && !REGIONS.includes(regionId)) return res.status(400).json({ error: REGION_ERROR });

    if (!gatewayName || !gatewayEui || !destinationIp || !port || !mode) {
      return res.status(400).json({ error: "All fields are required" });
    }
    const eui = String(gatewayEui).trim().toLowerCase();

    const old = await Gateway.findById(req.params.id);
    if (!old) return res.status(404).json({ error: "Gateway not found" });

    const clash = await Gateway.findByEuiOrName(eui, gatewayName, old._id);
    if (clash) return res.status(409).json({ error: "Gateway name or EUI already exists" });

    let cs = { enabled: chirpstack.isEnabled() };
    if (cs.enabled) {
      if (!EUI_REGEX.test(eui)) {
        return res.status(400).json({ error: "Gateway EUI must be 16 hex characters" });
      }
      try {
        const r = await chirpstack.updateGateway({
          oldGatewayEui: String(old.gatewayEui).trim().toLowerCase(),
          gatewayEui: eui,
          gatewayName,
          // an old gateway without a saved region: leave its ChirpStack tags alone unless a region is chosen
          regionId: regionId === "" && !old.regionId ? undefined : regionId,
        });
        cs = { enabled: true, ...r };
        console.log(`✅ Gateway synced to ChirpStack: ${eui}`);
      } catch (err) {
        console.error("❌ ChirpStack gateway error:", err.message);
        return res.status(csStatus(err)).json({ error: `ChirpStack: ${err.message}` });
      }
    }

    const updatedGateway = await Gateway.update(req.params.id, { gatewayName, gatewayEui: eui, destinationIp, port, mode, regionId: regionId ?? old.regionId ?? "" });
    if (!updatedGateway) return res.status(404).json({ error: "Gateway not found" });
    console.log(`✅ Gateway updated: ${req.params.id}`);
    res.json({ message: "Gateway updated successfully", gateway: updatedGateway, chirpstack: cs });
  } catch (err) {
    console.error("❌ Error updating gateway:", err.message);
    if (isUniqueViolation(err)) {
      return res.status(409).json({ error: "Gateway name or EUI already exists" });
    }
    res.status(500).json({ error: "Failed to update gateway" });
  }
};

// ── Location page ────────────────────────────────────────
// A coordinate must be a real number inside its range ("" / null / true are not numbers)
const toCoord = (v, min, max) => {
  if (v === null || v === undefined || v === "" || typeof v === "boolean") return NaN;
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : NaN;
};

// GET /api/gateways/map - every gateway with its location, status (active = heard an uplink in the last GATEWAY_ACTIVE_MINUTES) and last seen
const getGatewayMap = async (req, res) => {
  try {
    const SensorData = require("../models/SensorData"); // loaded here, so the other gateway calls do not need it
    const { GATEWAY_ACTIVE_MINUTES } = require("../config/env");
    const { normEui } = require("../utils/eui");

    const [gateways, lastSeenRows] = await Promise.all([
      Gateway.list(),
      SensorData.lastSeenPerGateway(),   // [{ gatewayId, lastSeen }], read from the index gateway_id + timestamp
    ]);

    const lastSeenByEui = new Map();
    for (const r of lastSeenRows) {
      const k = normEui(r.gatewayId);
      const t = r.lastSeen ? new Date(r.lastSeen).getTime() : 0;
      if (t > (lastSeenByEui.get(k) || 0)) lastSeenByEui.set(k, t);
    }

    const cutoff = Date.now() - GATEWAY_ACTIVE_MINUTES * 60 * 1000;
    res.json({
      activeMinutes: GATEWAY_ACTIVE_MINUTES,
      gateways: gateways.map((g) => {
        const last = lastSeenByEui.get(normEui(g.gatewayEui)) || null;
        return {
          id: String(g._id),
          name: g.gatewayName,
          eui: g.gatewayEui,
          mode: g.mode,
          regionId: g.regionId || "",
          latitude: g.latitude ?? null,
          longitude: g.longitude ?? null,
          altitude: g.altitude ?? null,
          lastSeen: last ? new Date(last).toISOString() : null,
          status: last && last >= cutoff ? "active" : "offline",
        };
      }),
    });
  } catch (err) {
    console.error("❌ Error building gateway map:", err.message);
    res.status(500).json({ error: "Failed to load gateway locations" });
  }
};

// PUT /api/gateways/:id/location  { latitude, longitude, altitude? }   (latitude and longitude both null = remove the location)
// When ChirpStack sync is on the location is written to the gateway in ChirpStack first.
const setGatewayLocation = async (req, res) => {
  try {
    const body = req.body || {};
    const clear = body.latitude === null && body.longitude === null;
    const latitude = clear ? null : toCoord(body.latitude, -90, 90);
    const longitude = clear ? null : toCoord(body.longitude, -180, 180);
    if (!clear && (Number.isNaN(latitude) || Number.isNaN(longitude))) {
      return res.status(400).json({ error: "Latitude must be between -90 and 90 and longitude between -180 and 180" });
    }
    let altitude = null;
    if (!clear && body.altitude !== undefined && body.altitude !== null && body.altitude !== "") {
      altitude = toCoord(body.altitude, -1000, 100000);
      if (Number.isNaN(altitude)) return res.status(400).json({ error: "Altitude must be a number (metres)" });
    }

    const gateway = await Gateway.findById(req.params.id);
    if (!gateway) return res.status(404).json({ error: "Gateway not found" });

    let cs = { enabled: chirpstack.isEnabled() };
    if (cs.enabled) {
      try {
        cs = { enabled: true, ...(await chirpstack.setGatewayLocation({
          gatewayEui: String(gateway.gatewayEui).trim().toLowerCase(),
          latitude: clear ? 0 : latitude, // ChirpStack has no "no location": 0, 0 is its default
          longitude: clear ? 0 : longitude,
          altitude,
        })) };
      } catch (err) {
        console.error("❌ ChirpStack gateway location error:", err.message);
        return res.status(csStatus(err)).json({ error: `ChirpStack: ${err.message}` });
      }
    }

    const updated = await Gateway.update(req.params.id, { latitude, longitude, altitude });
    console.log(`✅ Gateway location ${clear ? "removed" : "saved"}: ${req.params.id}`);
    res.json({ message: clear ? "Location removed" : "Location saved", gateway: updated, chirpstack: cs });
  } catch (err) {
    console.error("❌ Error saving gateway location:", err.message);
    res.status(500).json({ error: "Failed to save gateway location" });
  }
};

module.exports = { createGateway, getGateways, deleteGateway, updateGateway, getGateway, getGatewayMap, setGatewayLocation };
