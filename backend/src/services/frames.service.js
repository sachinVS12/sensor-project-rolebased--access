const crypto = require("crypto");

// LoRaWAN frames of the Analysis page: what ChirpStack shows in a device's "LoRaWAN frames" tab.
// The frames come from ChirpStack's StreamFrames (gRPC-web, see grpcWeb.js) as log items with a type, chips and a JSON body.

const MTYPES = ["JoinRequest", "JoinAccept", "UnconfirmedDataUp", "UnconfirmedDataDown", "ConfirmedDataUp", "ConfirmedDataDown", "RejoinRequest", "Proprietary"];
const hexLE = (buf) => Buffer.from(buf).reverse().toString("hex"); // LoRaWAN sends multi-byte fields little endian

// first defined value among the given key names (camelCase and snake_case)
const pick = (o, ...keys) => {
  if (!o || typeof o !== "object") return undefined;
  for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k];
  return undefined;
};

function parsePhyPayload(b64) {
  const out = { mType: null, devAddr: null, fCnt: null, fPort: null, adr: null, ack: null, joinEui: null, devEui: null, devNonce: null, payloadLength: null, phyLength: 0 };
  if (!b64 || typeof b64 !== "string") return out;
  const b = Buffer.from(b64, "base64");
  out.phyLength = b.length;
  if (b.length < 1) return out;
  const m = (b[0] >> 5) & 0x07;
  out.mType = MTYPES[m];
  if (m === 0 && b.length >= 23) {
    out.joinEui = hexLE(b.subarray(1, 9));
    out.devEui = hexLE(b.subarray(9, 17));
    out.devNonce = b[17] | (b[18] << 8);
  } else if (m >= 2 && m <= 5 && b.length >= 12) {
    out.devAddr = hexLE(b.subarray(1, 5));
    const fctrl = b[5];
    out.adr = (fctrl & 0x80) !== 0;
    out.ack = (fctrl & 0x20) !== 0;
    out.fCnt = b[6] | (b[7] << 8);
    const portAt = 8 + (fctrl & 0x0f);
    if (portAt < b.length - 4) {
      out.fPort = b[portAt];
      out.payloadLength = b.length - 4 - portAt - 1;
    }
  }
  return out;
}

function radioOf(tx) {
  const modulation = pick(tx, "modulation");
  const lora = modulation && (modulation.lora || modulation.Lora);
  return {
    frequency: pick(tx, "frequency") ?? null,
    spreadingFactor: pick(lora, "spreadingFactor", "spreading_factor") ?? null,
    bandwidth: pick(lora, "bandwidth") ?? null,
  };
}

const DOWNLINK_TYPES = new Set(["JoinAccept", "UnconfirmedDataDown", "ConfirmedDataDown"]);

// One item of ChirpStack's frame stream (api.LogItem: { id, time, description, body, properties }) -> a flat frame for the page.
//   description  the frame type ("UnconfirmedDataUp", "JoinRequest", ...)
//   properties   the chips the ChirpStack UI shows ("DevAddr", "DevEUI", ...), kept as they come
//   body         JSON text with the frame details (PHYPayload, txInfo, rxInfo). FCnt, FPort, gateways and radio data are read
//                from it when they are there, with the usual field names; the whole body is kept in `body` for the page.
function normalizeFrame(devEuiIn, item, deviceName = "") {
  if (!item || typeof item !== "object") return null;
  const devEui = String(devEuiIn).toLowerCase();

  let body = item.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      /* not JSON: shown as text */
    }
  }
  const obj = body && typeof body === "object" ? body : {};
  const props = item.properties && typeof item.properties === "object" ? item.properties : {};

  // PHYPayload: an object (JSON) or the raw bytes (base64)
  const phy = pick(obj, "phyPayload", "phy_payload");
  const raw = typeof phy === "string" ? parsePhyPayload(phy) : null;
  const mac = pick(phy && typeof phy === "object" ? phy : {}, "macPayload", "mac_payload");
  const fhdr = pick(mac, "fhdr");
  const mhdr = pick(phy && typeof phy === "object" ? phy : {}, "mhdr");

  const type = item.description || pick(mhdr, "mType", "m_type") || (raw && raw.mType) || "Unknown";
  const direction = DOWNLINK_TYPES.has(type) || (obj && (pick(obj, "downlinkId", "downlink_id") !== undefined)) ? "downlink" : "uplink";
  const time = item.time || new Date().toISOString();

  let gateways = [];
  const rx = pick(obj, "rxInfo", "rx_info");
  if (Array.isArray(rx)) {
    gateways = rx
      .map((r) => ({ id: String(pick(r, "gatewayId", "gateway_id") || ""), rssi: pick(r, "rssi") ?? null, snr: pick(r, "snr") ?? null }))
      .filter((g) => g.id);
  } else if (pick(obj, "gatewayId", "gateway_id")) {
    gateways = [{ id: String(pick(obj, "gatewayId", "gateway_id")), rssi: null, snr: null }];
  } else if (props["Gateway ID"] || props.GatewayID || props.gateway_id) {
    gateways = [{ id: String(props["Gateway ID"] || props.GatewayID || props.gateway_id), rssi: null, snr: null }];
  }

  const propList = Object.entries(props).map(([key, value]) => ({ key, value: String(value) })).sort((a, b) => a.key.localeCompare(b.key));
  const propOf = (...names) => {
    const hit = propList.find((p) => names.some((n) => p.key.toLowerCase() === n.toLowerCase()));
    return hit ? hit.value : null;
  };

  return {
    id: crypto.createHash("sha1").update(`${devEui}|${item.id || ""}|${time}|${type}|${typeof item.body === "string" ? item.body : ""}`).digest("hex").slice(0, 16),
    time,
    direction,
    devEui,
    deviceName,
    type,
    properties: propList,
    devAddr: propOf("DevAddr") || pick(fhdr, "devAddr", "dev_addr") || (raw && raw.devAddr) || null,
    fCnt: pick(fhdr, "fCnt", "f_cnt") ?? (raw && raw.fCnt) ?? null,
    fPort: pick(mac, "fPort", "f_port") ?? (raw && raw.fPort) ?? null,
    gateways,
    radio: radioOf(pick(obj, "txInfo", "tx_info")),
    body, // parsed JSON (or the text when it is not JSON)
  };
}

// Keeps one stream open per device (ChirpStack sends recent history first, then live frames) and calls onFrame for each
// frame once. A broken stream is opened again after a pause (3 s, doubling up to 30 s); a refused key or an unknown
// device is not retried. `stream(devEui, { signal, onMessage })` is chirpstack.streamDeviceFrames.
async function runFrameStreams({ devices, stream, onFrame, onStatus, signal, retryMs = 3000, maxRetryMs = 30000 }) {
  const seen = new Set();
  const order = [];
  const remember = (id) => {
    if (seen.has(id)) return false;
    seen.add(id);
    order.push(id);
    if (order.length > 5000) seen.delete(order.shift());
    return true;
  };
  const sleep = (ms) =>
    new Promise((resolve) => {
      const t = setTimeout(resolve, ms);
      signal.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
    });

  await Promise.all(
    devices.map(async (d) => {
      let wait = retryMs;
      while (!signal.aborted) {
        onStatus({ devEui: d.devEui, state: "listening" });
        try {
          await stream(d.devEui, {
            signal,
            onMessage: (result) => {
              wait = retryMs; // data is flowing
              const frame = normalizeFrame(d.devEui, result, d.name || "");
              if (frame && remember(frame.id)) onFrame(frame);
            },
          });
          if (signal.aborted) return;
          onStatus({ devEui: d.devEui, state: "retrying", message: "The ChirpStack frame stream ended" });
        } catch (err) {
          if (signal.aborted) return;
          const fatal = err && (err.status === 401 || err.status === 403 || err.status === 404);
          onStatus({ devEui: d.devEui, state: fatal ? "failed" : "retrying", message: err.message });
          if (fatal) return;
        }
        await sleep(wait);
        wait = Math.min(maxRetryMs, wait * 2);
      }
    })
  );
}

module.exports = { parsePhyPayload, normalizeFrame, runFrameStreams };
