// CSV form of a backup: one table per item, the same columns every time (a CSV needs fixed columns, JSON keeps everything).
// The file starts with a UTF-8 byte order mark so Excel shows non-English text correctly, and lines end with CRLF.

const col = (name, get, opts = {}) => ({ name, get: get || ((d) => d[name]), safe: !!opts.safe });
const cols = (...names) => names.map((n) => col(n));

const COLUMNS = {
  gateways: cols("_id", "gatewayName", "gatewayEui", "destinationIp", "port", "mode", "regionId", "latitude", "longitude", "altitude", "createdAt"),
  devices: cols("_id", "deviceName", "devEui", "joinEui", "applicationId", "mqttTopic", "mode", "gatewayId", "deviceProfileId", "isDisabled", "createdAt"),
  // the photo (a picture of up to 1 MB) does not belong in a table: only whether there is one
  admin: [...cols("_id", "username", "fullName", "email", "addressLabel", "address", "theme"), col("hasPhoto", (d) => !!d.photo), ...cols("createdAt", "updatedAt")],
  receivedData: [
    ...cols("_id", "deviceName", "devEui", "timestamp", "rssi", "snr", "fPort"),
    col("data", null, { safe: true }), // base64: may start with "+" and must stay exactly as received
    ...cols("gatewayId", "frequency", "dataRate", "spreadingFactor", "fCnt"),
    col("decodedKind", (d) => d.decodedPayload && d.decodedPayload.kind),
    col("decodedPayload", (d) => (d.decodedPayload === undefined || d.decodedPayload === null ? "" : JSON.stringify(d.decodedPayload))),
    col("createdAt"),
  ],
};

// One cell. Text that a spreadsheet would run as a formula (starts with = + - @) gets a leading ' so that opening a
// backup in Excel can never execute something a device or a user typed. `safe` columns are kept exactly as they are.
function csvCell(v, { safe = false } = {}) {
  if (v === null || v === undefined) return "";
  let s;
  if (v instanceof Date) s = Number.isNaN(v.getTime()) ? "" : v.toISOString();
  else if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  else if (typeof v === "boolean") return v ? "true" : "false";
  else if (typeof v === "object") s = JSON.stringify(v);
  else s = String(v);
  if (!safe && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const csvHeader = (key) => COLUMNS[key].map((c) => c.name).join(",");
const csvRow = (key, doc) => COLUMNS[key].map((c) => csvCell(c.get(doc), { safe: c.safe })).join(",");

module.exports = { COLUMNS, csvCell, csvHeader, csvRow };
