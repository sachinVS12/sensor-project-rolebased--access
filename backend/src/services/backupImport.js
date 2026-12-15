const fs = require("fs");

// Imports a backup file made by Settings > Database Backup (format "json") into PostgreSQL:
// gateways, devices, admin (profile + theme) and received data. Old ids (24 hex) are replaced by new UUIDs; the devices keep
// pointing to their gateway. Not in a backup (so not imported): feed data, downlinks, the topology drawings, the saved ChirpStack
// settings and the saved password - see README "Moving from MongoDB".

// Streams the elements of the arrays under "data" out of the backup file one by one, so a backup of any size is read with little memory.
// Yields [section, document] with section = "gateways" | "devices" | "admin" | "receivedData".
// (The file is { ..., "data": { "<section>": [ {...}, {...} ], ... }, "counts": {...} }: depth 2 holds the section names, depth 4 the documents.)
async function* readBackup(file) {
  const stream = fs.createReadStream(file, { encoding: "utf8", highWaterMark: 1 << 20 });
  let depth = 0;
  let inString = false;
  let escaped = false;
  let key = "";        // the string being read at depth 2 (a section name)
  let lastKey = "";
  let section = "";
  let doc = null;      // text of the document being collected
  for await (const chunk of stream) {
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk[i];
      if (doc !== null) doc += c;
      if (inString) {
        if (escaped) escaped = false;
        else if (c === "\\") escaped = true;
        else if (c === '"') { inString = false; if (depth === 2) lastKey = key; }
        else if (depth === 2) key += c;
        continue;
      }
      if (c === '"') { inString = true; key = ""; continue; }
      if (c === "{" || c === "[") {
        depth++;
        if (c === "[" && depth === 3) section = lastKey;
        else if (c === "{" && depth === 4 && doc === null) doc = "{";
      } else if (c === "}" || c === "]") {
        if (c === "}" && depth === 4 && doc !== null) {
          yield [section, JSON.parse(doc)];
          doc = null;
        }
        depth--;
      }
    }
  }
  if (depth !== 0 || inString) throw new Error("The file is not a complete backup (it ends in the middle of the data)");
}

const date = (v) => (v ? new Date(v) : undefined);
const num = (v) => (v === undefined || v === null ? null : v);
const BATCH = 1000;

// models: { Gateway, Node, UserPreference, SensorData }. log(text) reports progress.
async function importBackup(file, models, log = () => {}) {
  const { Gateway, Node, UserPreference, SensorData } = models;
  const gatewayIds = new Map();   // old id -> new id
  const counts = { gateways: 0, devices: 0, admin: 0, receivedData: 0 };
  let batch = [];

  const flush = async () => {
    if (!batch.length) return;
    await SensorData.insertMany(batch, undefined, false);
    counts.receivedData += batch.length;
    batch = [];
    if (counts.receivedData % 50000 === 0) log(`  ${counts.receivedData} uplinks...`);
  };

  // the file lists gateways before devices (the order of the backup), so a device always finds its gateway
  for await (const [section, d] of readBackup(file)) {
    if (section === "gateways") {
      const g = await Gateway.create({
        gatewayName: d.gatewayName, gatewayEui: d.gatewayEui, destinationIp: d.destinationIp, port: d.port, mode: d.mode,
        regionId: d.regionId || "", latitude: num(d.latitude), longitude: num(d.longitude), altitude: num(d.altitude), createdAt: date(d.createdAt),
      });
      gatewayIds.set(String(d._id), g._id);
      counts.gateways++;
    } else if (section === "devices") {
      await Node.create({
        deviceName: d.deviceName, devEui: d.devEui, joinEui: d.joinEui || "", applicationId: d.applicationId, mqttTopic: d.mqttTopic,
        mode: d.mode || "OTAA", gatewayId: (d.gatewayId && gatewayIds.get(String(d.gatewayId))) || null, deviceProfileId: d.deviceProfileId || "",
        isDisabled: d.isDisabled === true || d.isDisabled === "true", createdAt: date(d.createdAt),
      });
      counts.devices++;
    } else if (section === "admin") {
      await UserPreference.save(d.username, {
        theme: d.theme || "", fullName: d.fullName || "", email: d.email || "", addressLabel: d.addressLabel || "", address: d.address || "", photo: d.photo || "",
      });
      counts.admin++;
    } else if (section === "receivedData") {
      batch.push({   // every row has every column, so one INSERT can hold many rows
        deviceName: d.deviceName, devEui: d.devEui, timestamp: new Date(d.timestamp), rssi: num(d.rssi), snr: num(d.snr), fPort: num(d.fPort),
        data: d.data === undefined ? null : d.data, decodedPayload: d.decodedPayload === undefined ? null : d.decodedPayload,
        gatewayId: d.gatewayId === undefined ? null : d.gatewayId, frequency: num(d.frequency), dataRate: d.dataRate === undefined ? null : d.dataRate,
        spreadingFactor: num(d.spreadingFactor), fCnt: num(d.fCnt),
      });
      if (batch.length >= BATCH) await flush();
    }
  }
  await flush();
  return counts;
}

module.exports = { readBackup, importBackup };
