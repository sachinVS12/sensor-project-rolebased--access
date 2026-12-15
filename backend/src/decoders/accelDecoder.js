// ─── Accelerometer node (ChirpStack v4, FPort 20) ───
// The packets are the adc_codec packets (see adcCodecDecoder.js: 4-byte header, RAW12 or DELTA payload, every packet carries
// its own start index). The node sends one dataset of 4096 values = three axes one after the other:
//   X = samples 0..1365   Y = samples 1366..2731   Z = samples 2732..4095
//   mg = (value - 2048) * 1.953        rmsPeak = round(RMS of the axis in mg * 1.4141)  (the same formula as the node)
//
// The packets are collected by decodeAdcPacket (any order, duplicates, partial datasets saved by the timeout in uplink.service).
// When the dataset is complete, `accelerometer` is added to the result:
//   { unit: "mg", mgPerCount: 1.953, axes: { x: { from, count, mg: [...], rmsPeak }, y: {...}, z: {...} } }
// A dataset that does not have exactly 4096 samples keeps its samples and a warning, but gets no axes.
//
// Setting (backend/.env): ACCEL_FPORT = uplink port of the accelerometer data (default 20).
const { decodeAdcPacket } = require("./adcCodecDecoder");

const TOTAL = 4096;
const PER_AXIS = 1366;
const MG_PER_COUNT = 1.953;
const RMS_PEAK_FACTOR = 1.4141;

// read at call time so .env is always loaded
function accelFPort() {
  const n = Number(process.env.ACCEL_FPORT);
  return Number.isInteger(n) && n >= 1 && n <= 223 ? n : 20;
}

function axisOf(values, from, to) {
  const mg = values.slice(from, to).map((v) => Math.round((v - 2048) * MG_PER_COUNT));
  const rms = Math.sqrt(mg.reduce((s, v) => s + v * v, 0) / mg.length);
  return { from, count: mg.length, mg, rmsPeak: Math.round(rms * RMS_PEAK_FACTOR) };
}

function splitAxes(samples) {
  return {
    unit: "mg",
    mgPerCount: MG_PER_COUNT,
    axes: {
      x: axisOf(samples, 0, PER_AXIS),
      y: axisOf(samples, PER_AXIS, 2 * PER_AXIS),
      z: axisOf(samples, 2 * PER_AXIS, TOTAL),
    },
  };
}

// b64 = the "data" of the uplink. Same result as decodeChunkPacket (kind "chunk" / "dataset", or { error, hex }),
// and a complete dataset of 4096 samples also has result.accelerometer.
function decodeAccelPacket(devEui, b64) {
  const result = decodeAdcPacket(devEui, Buffer.from(b64, "base64"));
  if (result.error || result.kind !== "dataset") return result;
  if (result.samples.length === TOTAL) result.accelerometer = splitAxes(result.samples);
  else result.warning = `Accelerometer dataset has ${result.samples.length} samples, expected ${TOTAL}`;
  return result;
}

function printAccelSummary(r) {
  if (!r.accelerometer) return;
  const { x, y, z } = r.accelerometer.axes;
  console.log(`Accelerometer : rmsPeak X=${x.rmsPeak} mg | Y=${y.rmsPeak} mg | Z=${z.rmsPeak} mg`);
}

module.exports = { accelFPort, decodeAccelPacket, printAccelSummary, splitAxes, TOTAL, PER_AXIS, MG_PER_COUNT };
