
const path0 = require("path");
require("dotenv").config({ path: path0.resolve(__dirname, "../.env") });

const mqtt = require("mqtt");
const fs = require("fs");
const path = require("path");

const { parseArgs, resolveTarget } = require("../src/utils/senderTarget");

// ─── Environment configuration ──────────────────────────
const {
  MQTT_HOST,
  MQTT_USERNAME,
  MQTT_PASSWORD,
  MQTT_CA_CERT,
} = process.env;

if (!MQTT_HOST) {
  console.error("Missing MQTT_HOST in .env");
  process.exit(1);
}

// The device and its application are NOT in .env: they come from the registered devices (database) or from the command line.
// Run: node scripts/sender.js chunk   (single dataset)
// Run: node scripts/sender.js batch   (batch dataset)
// Run: node scripts/sender.js packed  (packed 12-bit dataset, 4096 samples; optional 2nd argument = data bytes per chunk, default 213 = 29 chunks)
// Run: node scripts/sender.js probe
// Run: node scripts/sender.js rak
// Add  --device <DevEUI>  to pick a device, and  --application <Application ID>  to skip the database completely.
const args = parseArgs(process.argv.slice(2));
if (args.error) {
  console.error(`❌ ${args.error}`);
  console.error("Usage: npm run sender -- <chunk|batch|packed|probe|rak> [bytes per chunk, packed only] [--device <DevEUI>] [--application <Application ID>]");
  process.exit(1);
}
const MODE = args.mode;

// set by main() once the device is known
let APPLICATION_ID = "";
let DEVICE_EUI = "";
let DEVICE_NAME = "";
let topic = "";

const options = {
  clientId: `mqtt-test-publisher-${Math.random().toString(16).slice(2, 10)}`,
  username: MQTT_USERNAME?.trim() || undefined,
  password: MQTT_PASSWORD?.trim() || undefined,
  reconnectPeriod: 5000,
  connectTimeout: 10000,
  clean: true,
  keepalive: 60,
};

if (MQTT_HOST.startsWith("mqtts://")) {
  const caPath = MQTT_CA_CERT || "./certs/ca.pem";
  options.ca = fs.readFileSync(path.resolve(__dirname, "..", caPath));
  options.rejectUnauthorized = true;
}

// ─── MQTT connection (opened by main(), after the device is known) ──
let client;

let fCnt = 1;

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// ─── Simulated ChirpStack uplink ─────────────────────────
function publishUplink(payload, fPort) {
  const uplink = {
    deduplicationId: `test-${Date.now()}-${Math.random()}`,
    time: new Date().toISOString(),
    deviceInfo: {
      tenantId: "test-tenant",
      tenantName: "Test Tenant",
      applicationId: APPLICATION_ID,
      applicationName: "Sensor Application",
      deviceProfileId: "test-profile",
      deviceProfileName: "Test Device Profile",
      deviceName: DEVICE_NAME,
      devEui: DEVICE_EUI,
      deviceClassEnabled: "CLASS_A",
    },
    devAddr: "01ABCDEF",
    adr: true,
    dr: 5,
    fCnt: fCnt++,
    fPort,
    confirmed: false,
    data: payload.toString("base64"),
    rxInfo: [
      {
        gatewayId: "test-gateway-001",
        rssi: -75,
        snr: 9.5,
        channel: 1,
        rfChain: 0,
        location: {},
        context: "dGVzdA==",
        uplinkId: 1,
        crcStatus: "CRC_OK",
        frequency: 868100000,
        gwTime: new Date().toISOString(),
        nsTime: new Date().toISOString(),
        fineTimestampType: "NONE",
      },
    ],
    txInfo: {
      frequency: 868100000,
      modulation: {
        lora: {
          bandwidth: 125000,
          spreadingFactor: 7,
          codeRate: "CR_4_5",
        },
      },
    },
  };

  return new Promise((resolve, reject) => {
    client.publish(
      topic,
      JSON.stringify(uplink),
      { qos: 0 },
      err => {
        if (err) return reject(err);

        console.log(
          `📡 Published | Device: ${DEVICE_NAME} | FPort: ${fPort} | FCnt: ${uplink.fCnt} | Bytes: ${payload.length}`
        );

        resolve();
      }
    );
  });
}

// ─── STM32 CHUNKED DATASET PUBLISHER ─────────────────────
// Packet format (FPort 2):
// [Type: 1 byte]          00 = single dataset, 01 = batch dataset, 02 = probe, 03 = packed 12-bit dataset
// [Total chunks: 1 byte]  1 to 255
// [Chunk number: 1 byte]  0-based
// [Samples: 16-bit LE]

async function publishChunkedDataset(type = 0) {
  console.log("\n🚀 Starting STM32 chunk simulation");
  console.log("Device:", DEVICE_EUI);

  const sampleCount = 2096;
  const totalBytes = sampleCount * 2;

  // Generate 2096 simulated ADC samples
  const dataset = Buffer.alloc(totalBytes);

  for (let i = 0; i < sampleCount; i++) {
    const value =
      2000 +
      Math.round(300 * Math.sin(i / 30)) +
      Math.round(Math.random() * 30);

    dataset.writeUInt16LE(value, i * 2);
  }

  // Keep each test packet small enough for typical
  // LoRaWAN payload limits. Actual limits depend on DR.
  const chunkSize = 100; // bytes of data per packet (without the 3-byte header)
  const totalChunks = Math.ceil(totalBytes / chunkSize);

  if (totalChunks > 255) {
    throw new Error(`Dataset needs ${totalChunks} chunks, the header allows at most 255`);
  }

  for (let chunk = 0; chunk < totalChunks; chunk++) {
    const offset = chunk * chunkSize;
    const length = Math.min(chunkSize, totalBytes - offset);

    const header = Buffer.from([type, totalChunks, chunk]);

    const packet = Buffer.concat([
      header,
      dataset.subarray(offset, offset + length),
    ]);

    await publishUplink(packet, 2);

    console.log(
      `Chunk ${chunk + 1}/${totalChunks}: number=${chunk}, length=${length}`
    );

    // Simulate time between LoRaWAN uplinks
    await delay(500);
  }

  console.log("\n✅ STM32 dataset simulation completed");
  console.log("Total samples:", sampleCount);
  console.log("Total chunks:", totalChunks);
}

// Packed 12-bit dataset (type 3): 4096 samples, two samples in every 3 bytes, packed the way the node firmware does (Pack12):
//   out[0] = a >> 4;  out[1] = ((a & 0x0F) << 4) | (b >> 8);  out[2] = b & 0xFF
// The test wave goes from about 1470 to 2760, so a correct decoder shows min ~1470 and max ~2760.
async function publishPackedDataset(chunkBytes = 213) {
  if (!Number.isInteger(chunkBytes) || chunkBytes < 3 || chunkBytes % 3 !== 0 || chunkBytes > 252) {
    throw new Error("Bytes per chunk must be a multiple of 3 (3 to 252), because every 3 bytes hold 2 samples");
  }
  console.log("\n🚀 Starting packed 12-bit dataset simulation");
  console.log("Device:", DEVICE_EUI);

  const sampleCount = 4096;
  const samples = Array.from({ length: sampleCount }, (_, i) => Math.round(2115 + 645 * Math.sin(i / 40)));
  const packed = Buffer.alloc((sampleCount / 2) * 3);
  for (let i = 0; i < sampleCount; i += 2) {
    const a = samples[i];
    const b = samples[i + 1];
    const o = (i / 2) * 3;
    packed[o] = a >> 4;
    packed[o + 1] = ((a & 0x0f) << 4) | (b >> 8);
    packed[o + 2] = b & 0xff;
  }

  const totalChunks = Math.ceil(packed.length / chunkBytes);
  if (totalChunks > 255) throw new Error(`Dataset needs ${totalChunks} chunks, the header allows at most 255`);

  for (let chunk = 0; chunk < totalChunks; chunk++) {
    const part = packed.subarray(chunk * chunkBytes, (chunk + 1) * chunkBytes);
    await publishUplink(Buffer.concat([Buffer.from([3, totalChunks, chunk]), part]), 2);
    console.log(`Chunk ${chunk + 1}/${totalChunks}: number=${chunk}, length=${part.length}`);
    await delay(500);
  }

  console.log("\n✅ Packed dataset simulation completed");
  console.log("Total samples:", sampleCount, "| min:", Math.min(...samples), "| max:", Math.max(...samples));
  console.log("Total chunks:", totalChunks);
}

// Probe packet: 02 01 00 <DR>
async function publishProbe(dataRate = 5) {
  console.log("\n🚀 Publishing probe packet, DR" + dataRate);
  await publishUplink(Buffer.from([2, 1, 0, dataRate]), 2);
}

// ─── RAK5146 SENSOR DATA PUBLISHER ───────────────────────
// Packet format:
// [Version: 1 byte]
// [Type: 1 byte]
// [Reserved: 1 byte]
// [Count: 1 byte]
// [Duration: 2 bytes BE]
// [Battery: 2 bytes BE]
// [Samples: 16-bit BE]

async function publishRak5146() {
  console.log("\n🚀 Starting RAK5146 simulation");

  const samples = [];

  for (let i = 0; i < 100; i++) {
    const value =
      2000 +
      Math.round(300 * Math.sin(i / 10)) +
      Math.round(Math.random() * 20);

    samples.push(value);
  }

  const headerSize = 8;
  const packet = Buffer.alloc(headerSize + samples.length * 2);

  packet.writeUInt8(1, 0);       // Version
  packet.writeUInt8(1, 1);       // Type
  packet.writeUInt8(0, 2);       // Reserved
  packet.writeUInt8(samples.length, 3);
  packet.writeUInt16BE(1000, 4); // Duration: 1000 ms
  packet.writeUInt16BE(370, 6);  // Battery: 3.70 V

  samples.forEach((value, index) => {
    packet.writeUInt16BE(value, headerSize + index * 2);
  });

  await publishUplink(packet, 2);

  console.log("✅ RAK5146 packet published");
  console.log("Samples:", samples.length);
  console.log("Battery: 3.70 V");
}

// ─── MQTT EVENTS ────────────────────────────────────────
function startMqtt() {
  client = mqtt.connect(MQTT_HOST, options);

client.on("connect", async () => {
  console.log("✅ Connected to MQTT broker");
  console.log("MQTT Host:", MQTT_HOST);
  console.log("Topic:", topic);
  console.log("Mode:", MODE);

  try {
    if (MODE === "chunk") {
      await publishChunkedDataset(0);
    } else if (MODE === "batch") {
      await publishChunkedDataset(1);
    } else if (MODE === "packed") {
      await publishPackedDataset(args.chunkBytes);
    } else if (MODE === "probe") {
      await publishProbe(5);
    } else if (MODE === "rak") {
      await publishRak5146();
    } else {
      console.error("Unknown mode. Use chunk, batch, packed, probe or rak.");
    }
  } catch (err) {
    console.error("❌ Publishing error:", err.message);
  } finally {
    client.end();
  }
});

client.on("error", err => {
  console.error("❌ MQTT Error:", err.message);
});

client.on("reconnect", () => {
  console.log("🔄 Reconnecting...");
});

client.on("offline", () => {
  console.log("⚠️ MQTT offline");
});
}

// ─── Which device? ─────────────────────────────────────
// registered devices from the database (the same DATABASE_URL the server uses)
async function loadDevices() {
  const { closeDB } = require("../src/config/db");
  const Node = require("../src/models/Node");
  try {
    return await Node.listBasic();   // id, deviceName, devEui, applicationId sorted by name
  } finally {
    await closeDB();
  }
}

function ask(question) {
  const rl = require("readline").createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(question, (a) => { rl.close(); resolve(a); }));
}

async function main() {
  let result;
  if (args.device && args.application) {
    result = resolveTarget([], args); // everything is given: no database needed
  } else {
    let nodes;
    try {
      nodes = await loadDevices();
    } catch (err) {
      console.error(`❌ Could not read the registered devices (${err.message}). Start PostgreSQL, or run with --device <DevEUI> --application <Application ID>.`);
      process.exit(1);
    }
    result = resolveTarget(nodes, args);
    if (result.choices) {
      if (!process.stdin.isTTY) {
        console.error("❌ Several devices are registered. Pick one with --device <DevEUI>:");
        for (const n of result.choices) console.error(`   ${n.devEui}  ${n.deviceName}`);
        process.exit(1);
      }
      console.log("Several devices are registered:");
      result.choices.forEach((n, i) => console.log(`  ${i + 1}) ${n.deviceName}  (${n.devEui})`));
      const n = Number(await ask("Which one? Number: "));
      const pick = result.choices[n - 1];
      if (!pick) {
        console.error("❌ Not a valid number.");
        process.exit(1);
      }
      result = resolveTarget([pick], { ...args, device: String(pick.devEui).toLowerCase() });
    }
  }
  if (result.error) {
    console.error(`❌ ${result.error}`);
    process.exit(1);
  }
  ({ devEui: DEVICE_EUI, applicationId: APPLICATION_ID, deviceName: DEVICE_NAME } = result.target);
  topic = `application/${APPLICATION_ID}/device/${DEVICE_EUI}/event/up`;
  console.log(`Device: ${DEVICE_NAME} (${DEVICE_EUI}) | Application: ${APPLICATION_ID}`);
  startMqtt();
}

main();
