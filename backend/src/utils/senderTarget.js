// Which device the test publisher (scripts/sender.js) pretends to be. Nothing is read from .env any more: the device and its
// application come from the registered devices in the database, or from the command line.
//   npm run sender -- chunk                         the only registered device (or a choice, when there are several)
//   npm run sender -- chunk --device 50c6c10d19c40cce
//   npm run sender -- rak --device 50c6c10d19c40cce --application 1b2c3d4e-0000-4000-8000-123456789abc   (no database needed)
//   npm run sender -- packed 213 --device ...       (the number after "packed" = data bytes per chunk)
const EUI = /^[0-9a-f]{16}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MODES = ["chunk", "batch", "packed", "probe", "rak"];

// argv = process.argv.slice(2) -> { mode, chunkBytes, device, application } or { error }
function parseArgs(argv) {
  const out = { mode: "chunk", chunkBytes: 213, device: "", application: "" };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = String(argv[i]);
    const m = /^--(device|application)(?:=(.*))?$/.exec(a);
    if (m) {
      const value = m[2] !== undefined ? m[2] : argv[++i];
      if (value === undefined || String(value).startsWith("--")) return { error: `--${m[1]} needs a value` };
      out[m[1]] = String(value).trim().toLowerCase();
    } else if (a.startsWith("-")) {
      return { error: `Unknown option ${a}` };
    } else {
      rest.push(a);
    }
  }
  if (rest[0] !== undefined) out.mode = rest[0];
  if (!MODES.includes(out.mode)) return { error: `Unknown mode "${out.mode}". Use ${MODES.join(", ")}.` };
  if (rest[1] !== undefined) {
    if (out.mode !== "packed") return { error: `Unexpected argument "${rest[1]}"` };
    out.chunkBytes = Number(rest[1]);
  }
  if (rest.length > 2) return { error: `Unexpected argument "${rest[2]}"` };
  if (out.device && !EUI.test(out.device)) return { error: "--device must be the 16 hex characters of the DevEUI" };
  if (out.application && !UUID.test(out.application)) return { error: "--application must be the Application ID (a UUID), not the name" };
  return out;
}

// nodes = registered devices [{ deviceName, devEui, applicationId }]; opts = { device, application } from parseArgs
// -> { target: { devEui, applicationId, deviceName } }  |  { choices: [nodes] } (several devices, the user has to pick)  |  { error }
function resolveTarget(nodes, opts = {}) {
  const list = (nodes || []).filter((n) => n && n.devEui && n.applicationId);
  if (opts.device) {
    const n = list.find((x) => String(x.devEui).toLowerCase() === opts.device);
    const applicationId = opts.application || (n && n.applicationId);
    if (!applicationId) return { error: `Device ${opts.device} is not registered. Add it on the Device Creation page, or also pass --application <Application ID>.` };
    return { target: { devEui: opts.device, applicationId, deviceName: n ? n.deviceName : "test-device" } };
  }
  if (list.length === 0) return { error: "No device is registered yet. Add one on the Device Creation page, or run with --device <DevEUI> --application <Application ID>." };
  if (list.length === 1) return { target: { devEui: list[0].devEui, applicationId: opts.application || list[0].applicationId, deviceName: list[0].deviceName } };
  return { choices: list };
}

module.exports = { parseArgs, resolveTarget, MODES };
