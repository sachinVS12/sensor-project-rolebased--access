const crypto = require("crypto");
const Node = require("../models/Node");
const FeedData = require("../models/FeedData");
const Downlink = require("../models/Downlink");
const mqttService = require("../services/mqtt.service");
const { broadcastDownlinkUpdate } = require("../services/websocket.service");
const chirpstack = require("../services/chirpstack.service");
const { DOWNLINK_CHUNK_BYTES, MAX_DOWNLINK_CHUNKS, parseDownlinkData } = require("../services/downlink.service");

// Feed Data -> POST /api/downlinks publishes to ChirpStack's
//   application/<appId>/device/<devEui>/command/down
// Queue     -> GET  /api/downlinks lists what was sent and its status:
//   queued -> transmitted (txack event) -> acknowledged (ack event, confirmed only)
const sendDownlink = async (req, res) => {
  try {
    const { devEui, fPort, confirmed, format, data } = req.body;

    const eui = String(devEui || "").trim().toLowerCase();
    const node = await Node.findByDevEui(eui);
    if (!node) return res.status(404).json({ error: "Device not found" });

    const port = Number(fPort);
    if (!Number.isInteger(port) || port < 1 || port > 223) {
      return res.status(400).json({ error: "FPort must be a whole number from 1 to 223" });
    }
    const allowedPort = await FeedData.findByDevEuiAndPort(node.devEui, port);
    if (!allowedPort) {
      return res.status(400).json({ error: "FPort is not in this device's saved Feed Data. Upload it in the Feed Data tab first." });
    }

    let bytes;
    try {
      bytes = parseDownlinkData(format, data);
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }
    if (bytes.length === 0) {
      return res.status(400).json({ error: "Data is required" });
    }

    // Split into fixed 240-byte chunks: 240 bytes = 1 chunk, 300 bytes = 240 + 60
    const chunks = [];
    for (let i = 0; i < bytes.length; i += DOWNLINK_CHUNK_BYTES) {
      chunks.push(bytes.subarray(i, i + DOWNLINK_CHUNK_BYTES));
    }
    if (chunks.length > MAX_DOWNLINK_CHUNKS) {
      return res.status(400).json({
        error: `Data is too long: ${bytes.length} bytes needs ${chunks.length} chunks (maximum ${MAX_DOWNLINK_CHUNKS} chunks of ${DOWNLINK_CHUNK_BYTES} bytes)`,
      });
    }

    const topic = `application/${node.applicationId}/device/${node.devEui}/command/down`;
    const downlinks = [];
    const messageId = crypto.randomUUID();   // ties all chunks of this message together
    const sentAt = new Date();               // same time on every chunk so they list together
    let failure = "";                        // set when a chunk cannot be sent

    // Every submitted chunk is saved to the database first (so it always shows on the Task page),
    // then sent in order. If one chunk fails, it and the rest are saved as "failed".
    for (const [i, chunk] of chunks.entries()) {
      const payload = {
        devEui: node.devEui,
        confirmed: !!confirmed,
        fPort: port,
        data: chunk.toString("base64"),
      };

      let downlink = await Downlink.create({
        devEui: node.devEui,
        deviceName: node.deviceName,
        applicationId: node.applicationId,
        fPort: port,
        confirmed: !!confirmed,
        data: payload.data,
        dataHex: chunk.toString("hex").toUpperCase(),
        messageId,
        chunkIndex: i + 1,
        chunkTotal: chunks.length,
        status: failure ? "failed" : "queued",
        error: failure ? "Not sent because an earlier chunk failed" : "",
        createdAt: sentAt,
      });
      downlinks.push(downlink);
      broadcastDownlinkUpdate(downlink, "created");

      if (failure) continue;

      try {
        await mqttService.publish(topic, JSON.stringify(payload));
        console.log(`⬇️  Downlink chunk ${i + 1}/${chunks.length} queued for ${node.deviceName} (${node.devEui}) fPort ${port}: ${chunk.length} bytes`);
      } catch (e) {
        failure = e.message || "Failed to publish to the MQTT broker";
        downlink = await Downlink.update(downlink._id, { status: "failed", error: failure });
        downlinks[downlinks.length - 1] = downlink;   // the reply shows the chunk as failed
        broadcastDownlinkUpdate(downlink);
        console.error(`❌ Chunk ${i + 1}/${chunks.length} failed for ${node.deviceName}:`, failure);
      }
    }

    if (failure) {
      return res.status(502).json({
        error: `${failure}. Your data was saved on the Task page as Failed.`,
        downlinks,
      });
    }

    res.status(201).json({
      message: chunks.length === 1 ? "Downlink queued" : `${chunks.length} downlink chunks queued`,
      totalBytes: bytes.length,
      chunks: chunks.length,
      downlinks,
    });
  } catch (err) {
    console.error("❌ Error sending downlink:", err.message);
    res.status(500).json({ error: "Failed to send downlink" });
  }
};

const getDownlinks = async (req, res) => {
  try {
    const list = await Downlink.list({
      devEui: req.query.devEui ? String(req.query.devEui).toLowerCase() : undefined,
      status: req.query.status ? String(req.query.status) : undefined,
      limit: 200,
    });

    // the device is referenced by its DevEUI: show its current name and application, not the copy saved at send time
    const nodes = await Node.list();
    const byEui = new Map(nodes.map((n) => [n.devEui.toLowerCase(), n]));
    res.json(
      list.map((d) => {
        const o = { ...d };
        const n = byEui.get((o.devEui || "").toLowerCase());
        if (n) {
          o.deviceName = n.deviceName;
          o.applicationId = n.applicationId;
        }
        return o;
      })
    );
  } catch (err) {
    console.error("❌ Error fetching downlinks:", err.message);
    res.status(500).json({ error: "Failed to fetch downlinks" });
  }
};

// Deleting entries that are still "queued" also takes them out of the device queue in ChirpStack: otherwise ChirpStack would still
// send them, and their txack would be counted for the next entry of this list (every later status would be off by one).
// rows = the entries to delete. -> { ok: true, cs } or { ok: false, status, error } (then nothing was deleted)
async function takeOutOfChirpstack(rows) {
  const queued = rows.filter((d) => d.status === "queued");
  const cs = { enabled: chirpstack.isEnabled() };
  if (!cs.enabled || !queued.length) return { ok: true, cs };
  const byDevice = new Map();
  for (const d of queued) {
    const eui = String(d.devEui || "").toLowerCase();
    if (!byDevice.has(eui)) byDevice.set(eui, []);
    byDevice.get(eui).push({ fPort: d.fPort, data: d.data });
  }
  cs.removedFromQueue = 0;
  for (const [eui, items] of byDevice) {
    try {
      const r = await chirpstack.removeFromDeviceQueue(eui, items);
      cs.removedFromQueue += r.removed;
      if (r.warning) cs.warning = r.warning;
    } catch (err) {
      if (err.notFound) continue;   // the device is gone in ChirpStack: its queue too
      console.error("❌ ChirpStack queue error:", err.message);
      return { ok: false, status: err.status === 409 ? 409 : 502, error: `ChirpStack: ${err.message} The entry was not deleted.` };
    }
  }
  return { ok: true, cs };
}

async function deleteRows(rows, res) {
  const out = await takeOutOfChirpstack(rows);
  if (!out.ok) return res.status(out.status).json({ error: out.error });
  for (const d of rows) {
    const removed = await Downlink.remove(d._id);
    if (removed) broadcastDownlinkUpdate(removed, "deleted");
  }
  res.json({ message: rows.length === 1 ? "Downlink removed" : `${rows.length} downlink chunks removed`, removed: rows.length, chirpstack: out.cs });
}

// DELETE /api/downlinks/:id   one entry (a queued one is taken out of ChirpStack's device queue too)
const deleteDownlink = async (req, res) => {
  try {
    const row = await Downlink.findById(req.params.id);
    if (!row) return res.status(404).json({ error: "Downlink not found" });
    await deleteRows([row], res);
  } catch (err) {
    console.error("❌ Error removing downlink:", err.message);
    res.status(500).json({ error: "Failed to remove downlink" });
  }
};

// DELETE /api/downlinks/message/:messageId   every chunk of one message (what the Task page deletes), in one go
const deleteMessage = async (req, res) => {
  try {
    const rows = await Downlink.listByMessage(req.params.messageId);
    if (!rows.length) return res.status(404).json({ error: "Downlink not found" });
    await deleteRows(rows, res);
  } catch (err) {
    console.error("❌ Error removing downlink message:", err.message);
    res.status(500).json({ error: "Failed to remove downlink" });
  }
};

module.exports = { sendDownlink, getDownlinks, deleteDownlink, deleteMessage };
