// Just enough gRPC-web + protobuf to read ChirpStack's "StreamDeviceFrames" (the LoRaWAN frames of a device) with plain fetch,
// without extra packages. The ChirpStack REST proxy (port 8090) has no endpoint for it; the ChirpStack server itself
// (port 8080, the one the web UI talks to) does, through gRPC-web.
//
//   request  api.StreamDeviceFramesRequest { string dev_eui = 1; }
//   stream   api.LogItem { string id = 1; Timestamp time = 2; string description = 3; string body = 4; map<string,string> properties = 5; }
//   framing  1 flag byte (0 = message, 0x80 = trailers) + 4 byte big-endian length + data

function varint(n) {
  const out = [];
  while (n > 127) {
    out.push((n % 128) | 128);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return Buffer.from(out);
}

function stringField(field, value) {
  const data = Buffer.from(String(value), "utf8");
  return Buffer.concat([varint((field << 3) | 2), varint(data.length), data]);
}

// one gRPC-web frame around a protobuf message
function frame(message, flag = 0) {
  const head = Buffer.alloc(5);
  head[0] = flag;
  head.writeUInt32BE(message.length, 1);
  return Buffer.concat([head, message]);
}

const encodeStreamFramesRequest = (devEui) => frame(stringField(1, devEui));

function readVarint(buf, pos) {
  let result = 0;
  let mul = 1;
  for (let i = 0; i < 10; i++) {
    if (pos >= buf.length) throw new Error("truncated protobuf");
    const b = buf[pos++];
    result += (b & 0x7f) * mul;
    if (b < 128) return [result, pos];
    mul *= 128;
  }
  throw new Error("bad protobuf varint");
}

// the fields of one protobuf message: [{ field, wire, value }] (value: number for varints, Buffer for the rest)
function readFields(buf) {
  const out = [];
  let pos = 0;
  while (pos < buf.length) {
    let key;
    [key, pos] = readVarint(buf, pos);
    const field = Math.floor(key / 8);
    const wire = key % 8;
    if (wire === 0) {
      let v;
      [v, pos] = readVarint(buf, pos);
      out.push({ field, wire, value: v });
    } else if (wire === 2) {
      let len;
      [len, pos] = readVarint(buf, pos);
      if (pos + len > buf.length) throw new Error("truncated protobuf");
      out.push({ field, wire, value: buf.subarray(pos, pos + len) });
      pos += len;
    } else if (wire === 1 || wire === 5) {
      const n = wire === 1 ? 8 : 4;
      if (pos + n > buf.length) throw new Error("truncated protobuf");
      out.push({ field, wire, value: buf.subarray(pos, pos + n) });
      pos += n;
    } else {
      throw new Error(`unsupported protobuf wire type ${wire}`);
    }
  }
  return out;
}

function decodeTimestamp(buf) {
  let seconds = 0;
  let nanos = 0;
  for (const f of readFields(buf)) {
    if (f.field === 1 && f.wire === 0) seconds = f.value;
    if (f.field === 2 && f.wire === 0) nanos = f.value;
  }
  return new Date(seconds * 1000 + Math.floor(nanos / 1e6)).toISOString();
}

// api.LogItem -> { id, time, description, body, properties }
function decodeLogItem(buf) {
  const item = { id: "", time: null, description: "", body: "", properties: {} };
  for (const f of readFields(buf)) {
    if (f.wire !== 2) continue;
    if (f.field === 1) item.id = f.value.toString("utf8");
    else if (f.field === 2) item.time = decodeTimestamp(f.value);
    else if (f.field === 3) item.description = f.value.toString("utf8");
    else if (f.field === 4) item.body = f.value.toString("utf8");
    else if (f.field === 5) {
      let key = "";
      let value = "";
      for (const e of readFields(f.value)) {
        if (e.field === 1 && e.wire === 2) key = e.value.toString("utf8");
        if (e.field === 2 && e.wire === 2) value = e.value.toString("utf8");
      }
      if (key) item.properties[key] = value;
    }
  }
  return item;
}

// "grpc-status: 0\r\ngrpc-message: ..." -> { status, message }
function parseTrailers(buf) {
  const t = { status: 0, message: "" };
  for (const line of buf.toString("utf8").split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i < 0) continue;
    const k = line.slice(0, i).trim().toLowerCase();
    const v = line.slice(i + 1).trim();
    if (k === "grpc-status") t.status = Number(v) || 0;
    if (k === "grpc-message") t.message = decodeURIComponent(v);
  }
  return t;
}

// feeds on response chunks; push() returns the complete frames found so far:
// { type: "message", data: Buffer } or { type: "trailers", status, message }
class GrpcWebReader {
  constructor() {
    this.buf = Buffer.alloc(0);
  }

  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, Buffer.from(chunk)]) : Buffer.from(chunk);
    const out = [];
    while (this.buf.length >= 5) {
      const len = this.buf.readUInt32BE(1);
      if (this.buf.length < 5 + len) break;
      const flag = this.buf[0];
      const data = this.buf.subarray(5, 5 + len);
      this.buf = this.buf.subarray(5 + len);
      out.push((flag & 0x80) !== 0 ? { type: "trailers", ...parseTrailers(data) } : { type: "message", data });
    }
    return out;
  }
}

module.exports = { varint, stringField, frame, encodeStreamFramesRequest, decodeLogItem, parseTrailers, GrpcWebReader };
