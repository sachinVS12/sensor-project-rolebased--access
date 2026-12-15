const chirpstack = require("../services/chirpstack.service");
const { runFrameStreams } = require("../services/frames.service");

const MAX_DEVICES = (() => {
  const n = Number(process.env.ANALYSIS_MAX_DEVICES);
  return Number.isInteger(n) && n >= 1 && n <= 200 ? n : 50;
})();
const MAX_STREAMS = 300; // streams open to ChirpStack at the same time, all browsers together
let openStreams = 0;

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const HEX16 = /^[0-9a-fA-F]{16}$/;

// GET /api/analysis/frames?applicationId=<id>[&devEui=<eui>]
// Server-sent events with the ChirpStack LoRaWAN frames of one device, or of every device of the application.
//   event: frame    data: { ...frame }
//   event: status   data: { devEui, state: "listening" | "retrying" | "failed", message? }
//   event: notice   data: { message }
const streamFrames = async (req, res) => {
  if (!chirpstack.isEnabled()) {
    return res.status(503).json({ error: "ChirpStack is not connected. Set the ChirpStack address in backend/.env, save a tenant in Settings > Tenant Keys and choose it on the Topology page." });
  }
  const applicationId = String(req.query.applicationId || "").trim();
  const devEuiParam = String(req.query.devEui || "").trim();
  if (applicationId && !UUID.test(applicationId)) return res.status(400).json({ error: "Invalid application ID" });
  if (devEuiParam && !HEX16.test(devEuiParam)) return res.status(400).json({ error: "Invalid DevEUI" });
  if (!applicationId && !devEuiParam) return res.status(400).json({ error: "Select an application" });

  let devices;
  let truncated = false;
  try {
    if (devEuiParam) {
      devices = [{ devEui: devEuiParam.toLowerCase(), name: "" }];
    } else {
      devices = await chirpstack.listApplicationDevices(applicationId);
      if (devices.length > MAX_DEVICES) {
        devices = devices.slice(0, MAX_DEVICES);
        truncated = true;
      }
    }
  } catch (err) {
    return res.status(err.status === 404 ? 404 : 502).json({ error: err.message });
  }
  if (openStreams + devices.length > MAX_STREAMS) {
    return res.status(503).json({ error: "Too many frame streams are open right now. Try again in a moment." });
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no", // nginx: do not buffer the stream
  });
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  res.write(": open\n\n");
  if (truncated) send("notice", { message: `This application has more than ${MAX_DEVICES} devices: showing the first ${MAX_DEVICES}. Select a device to see the others.` });
  if (devices.length === 0) send("notice", { message: "This application has no devices." });
  send("devices", { count: devices.length });

  const abort = new AbortController();
  const heartbeat = setInterval(() => res.write(": ping\n\n"), 20000);
  openStreams += devices.length;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    clearInterval(heartbeat);
    abort.abort();
    openStreams -= devices.length;
  };
  res.on("close", release);

  runFrameStreams({
    devices,
    stream: chirpstack.streamDeviceFrames,
    onFrame: (frame) => send("frame", frame),
    onStatus: (status) => send("status", status),
    signal: abort.signal,
  }).catch((err) => console.error("❌ Frame stream error:", err.message));
};

module.exports = { streamFrames };
