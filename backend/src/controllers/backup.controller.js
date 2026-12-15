const Gateway = require("../models/Gateway");
const Node = require("../models/Node");
const UserPreference = require("../models/UserPreference");
const SensorData = require("../models/SensorData");
const { normEui } = require("../utils/eui");
const { csvHeader, csvRow } = require("../services/backupCsv");
const { ZipWriter } = require("../services/zipStream");

// Settings > Database Backup.
//   GET /api/backup/summary   what is in the database (counts, sizes, newest entry) + the data for the charts
//   GET /api/backup/download  the backup as one file, streamed record by record (received data can be very large):
//                             format=json  one JSON file with all chosen items
//                             format=csv   one .csv for a single item, or one .zip with a .csv per item when several are chosen
//
// ITEMS is the whole list of what can be backed up. The login password (table credentials) and the password-reset
// records are NOT in it on purpose: a backup file must never carry password hashes.
const ITEMS = [
  { key: "gateways", label: "Gateways", model: Gateway, latestField: "createdAt" },
  { key: "devices", label: "Devices", model: Node, latestField: "createdAt" },
  { key: "admin", label: "Admin", model: UserPreference, latestField: "updatedAt" },   // admin profile + theme
  { key: "receivedData", label: "Received data", model: SensorData, latestField: "timestamp" },
];

const WINDOW_DAYS = 14;   // the charts show the last 14 days of received data
const TOP = 8;            // gateways / devices shown in the bar charts
const DAY_MS = 24 * 60 * 60 * 1000;

// size of the data of one table (with its indexes) in bytes (null when PostgreSQL cannot tell)
async function dataSize(model, count) {
  if (count === 0) return 0;
  try {
    const size = await model.dataSize();
    return Number.isFinite(size) ? size : null;
  } catch {
    return null;
  }
}

async function newest(model, field) {
  const v = await model.newest(field);
  return v ? new Date(v).toISOString() : null;
}

const getSummary = async (req, res, next) => {
  try {
    const now = Date.now();
    const startOfToday = Math.floor(now / DAY_MS) * DAY_MS;
    const since = new Date(startOfToday - (WINDOW_DAYS - 1) * DAY_MS);

    const [items, dayRows, gatewayRows, deviceRows, gateways] = await Promise.all([
      Promise.all(ITEMS.map(async (it) => {
        const count = await it.model.estimatedCount();
        const [sizeBytes, latest] = await Promise.all([dataSize(it.model, count), count ? newest(it.model, it.latestField) : null]);
        return { key: it.key, label: it.label, count, sizeBytes, latest };
      })),
      SensorData.countPerDay(since),          // [{ day: "YYYY-MM-DD", count }]
      SensorData.countPerGateway(since),      // [{ gatewayId, count }]
      SensorData.topDevices(since, TOP),      // [{ devEui, name, count }]
      Gateway.list(),
    ]);

    // one entry per day of the window, zero-filled
    const perDay = new Map(dayRows.map((r) => [r.day, r.count]));
    const receivedPerDay = [];
    for (let i = WINDOW_DAYS - 1; i >= 0; i--) {
      const day = new Date(startOfToday - i * DAY_MS).toISOString().slice(0, 10);
      receivedPerDay.push({ day, count: perDay.get(day) || 0 });
    }

    // per gateway: the gateway's name when it is registered, otherwise its EUI (ids that differ only by case / separators are one gateway)
    const nameByEui = new Map(gateways.map((g) => [normEui(g.gatewayEui), g.gatewayName]));
    const byGateway = new Map();
    for (const r of gatewayRows) {
      const k = normEui(r.gatewayId);
      byGateway.set(k, (byGateway.get(k) || 0) + r.count);
    }
    const receivedPerGateway = [...byGateway]
      .map(([k, value]) => ({ label: nameByEui.get(k) || k, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, TOP);

    const receivedPerDevice = deviceRows.map((r) => ({ label: r.name || String(r.devEui), value: r.count }));

    res.json({ generatedAt: new Date(now).toISOString(), windowDays: WINDOW_DAYS, items, receivedPerDay, receivedPerGateway, receivedPerDevice });
  } catch (err) {
    next(err);
  }
};

// ?include=gateways,devices   (no parameter = everything). Unknown names are refused, nothing else can be read this way.
function parseInclude(raw) {
  if (raw === undefined) return ITEMS;
  const out = [];
  for (const name of String(raw).split(",").map((s) => s.trim()).filter(Boolean)) {
    const item = ITEMS.find((i) => i.key === name);
    if (!item) return null;
    if (!out.includes(item)) out.push(item);
  }
  return out.length ? out : null;
}

const FORMATS = ["json", "csv"];
const parseFormat = (raw) => (raw === undefined ? "json" : typeof raw === "string" && FORMATS.includes(raw) ? raw : null);

const pad = (n) => String(n).padStart(2, "0");
const stamp = (d) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;

const PIECE = 64 * 1024; // CSV text is sent in pieces of about this size
const records = (item) => item.model.iterate();   // every row, in id order, read page by page

// the whole backup as one JSON document
async function streamJson(items, exportedAt, write, isAborted) {
  await write(`{"app":"sensors","format":1,"exportedAt":${JSON.stringify(exportedAt.toISOString())},"note":"Passwords are never part of a backup.","data":{`);
  const counts = {};
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    await write(`${i ? "," : ""}${JSON.stringify(item.key)}:[`);
    let n = 0;
    for await (const doc of records(item)) {
      if (isAborted()) break; // leaving the loop stops reading more pages
      await write(`${n ? "," : ""}${JSON.stringify(doc)}`);
      n++;
    }
    await write("]");
    counts[item.key] = n;
  }
  await write(`},"counts":${JSON.stringify(counts)}}`);
}

// one item as CSV text: push(text) is called with pieces of the file
async function streamCsv(item, push, isAborted) {
  let buf = `\uFEFF${csvHeader(item.key)}\r\n`;
  for await (const doc of records(item)) {
    if (isAborted()) break;
    buf += `${csvRow(item.key, doc)}\r\n`;
    if (buf.length >= PIECE) {
      await push(buf);
      buf = "";
    }
  }
  if (buf) await push(buf);
}

const downloadBackup = async (req, res, next) => {
  const q = req.query || {};
  const items = parseInclude(q.include);
  if (!items) return res.status(400).json({ error: "Choose what to back up: gateways, devices, admin, receivedData" });
  const format = parseFormat(q.format);
  if (!format) return res.status(400).json({ error: "Choose a format: json or csv" });

  const exportedAt = new Date();
  let aborted = false; // the browser closed the download
  res.on("close", () => { if (!res.writableEnded) aborted = true; });
  const isAborted = () => aborted;

  // write one piece; wait when the connection is slower than the database, so a big backup never piles up in memory
  const write = async (chunk) => {
    if (aborted) return;
    if (res.write(chunk) === false) {
      await new Promise((resolve) => {
        const done = () => { res.off("drain", done); res.off("close", done); resolve(); };
        res.once("drain", done);
        res.once("close", done);
      });
    }
  };

  try {
    res.status(200);
    res.setHeader("Cache-Control", "no-store");
    const when = stamp(exportedAt);
    const attach = (type, name) => {
      res.setHeader("Content-Type", type);
      res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
    };

    if (format === "json") {
      attach("application/json; charset=utf-8", `sensors-backup-${when}.json`);
      await streamJson(items, exportedAt, write, isAborted);
    } else if (items.length === 1) {
      attach("text/csv; charset=utf-8", `sensors-${items[0].key}-${when}.csv`);
      await streamCsv(items[0], write, isAborted);
    } else {
      attach("application/zip", `sensors-backup-${when}.zip`);
      const zip = new ZipWriter(write, exportedAt);
      for (const item of items) {
        if (aborted) break;
        await zip.addFile(`${item.key}.csv`, (push) => streamCsv(item, push, isAborted));
      }
      if (!aborted) await zip.finish();
    }
    if (!aborted) res.end();
  } catch (err) {
    console.error("❌ Backup failed:", err && err.message ? err.message : err);
    if (!res.headersSent) {
      res.removeHeader("Content-Disposition"); // a plain JSON error, not a file
      res.removeHeader("Content-Type");
      return next(err);
    }
    res.destroy(err); // half a file was sent: cut the connection, so the browser reports a failed download instead of keeping a broken file
  }
};

module.exports = { getSummary, downloadBackup, ITEMS, parseInclude, parseFormat, WINDOW_DAYS };
