const zlib = require("zlib");

// A small streaming ZIP writer (no dependency): each file is compressed (deflate) while it is produced and sent on at once,
// so a big collection never has to fit in memory. Sizes are not known when a file starts, so they follow the data
// ("data descriptor"), which every common unzip tool (Windows, macOS, 7-Zip, unzip) reads. Limit: 4 GB per file / archive (no ZIP64).

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

// running CRC-32: start with 0xFFFFFFFF, feed the pieces, finish with (crc ^ 0xFFFFFFFF) >>> 0
function crc32Update(crc, buf) {
  for (let i = 0; i < buf.length; i++) crc = (TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8)) >>> 0;
  return crc;
}
const crc32 = (buf) => (crc32Update(0xffffffff, buf) ^ 0xffffffff) >>> 0;

const MAX = 0xffffffff;
const FLAGS = 0x0808; // bit 3: sizes follow the data, bit 11: file names are UTF-8

function dosDateTime(d) {
  const time = (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1);
  const date = (Math.max(0, d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate();
  return { time, date };
}

class ZipWriter {
  // write(buffer): async function that sends bytes on (it may wait for a slow connection)
  constructor(write, date = new Date()) {
    this.write = write;
    this.dos = dosDateTime(date);
    this.offset = 0;
    this.entries = [];
  }

  async _out(buf) {
    this.offset += buf.length;
    if (this.offset > MAX) throw new Error("The ZIP file is too large (4 GB limit): back up fewer items or use the JSON format");
    await this.write(buf);
  }

  // produce(push): async; call `await push(text)` for every piece of the file
  async addFile(name, produce) {
    const nameBuf = Buffer.from(name, "utf8");
    const localOffset = this.offset;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(FLAGS, 6);
    head.writeUInt16LE(8, 8); // deflate
    head.writeUInt16LE(this.dos.time, 10);
    head.writeUInt16LE(this.dos.date, 12);
    head.writeUInt16LE(nameBuf.length, 26);
    await this._out(Buffer.concat([head, nameBuf]));

    const d = zlib.createDeflateRaw({ level: 6 });
    const out = [];
    d.on("data", (b) => out.push(b));
    const ended = new Promise((resolve, reject) => { d.on("end", resolve); d.on("error", reject); });
    ended.catch(() => {}); // a failure is reported by the awaits below, not as an unhandled rejection

    let crc = 0xffffffff;
    let usize = 0;
    let csize = 0;
    const drain = async () => {
      while (out.length) {
        const b = out.shift();
        csize += b.length;
        await this._out(b);
      }
    };
    const push = async (data) => {
      const b = Buffer.isBuffer(data) ? data : Buffer.from(String(data), "utf8");
      if (!b.length) return;
      usize += b.length;
      if (usize > MAX) throw new Error("A file in the ZIP is larger than 4 GB: back up fewer items or use the JSON format");
      crc = crc32Update(crc, b);
      d.write(b);
      await new Promise((resolve) => d.flush(zlib.constants.Z_SYNC_FLUSH, resolve)); // hand the compressed bytes on now
      await drain();
    };

    try {
      await produce(push);
      d.end();
      await ended;
      await drain();
    } catch (err) {
      d.destroy();
      throw err;
    }

    const crcFinal = (crc ^ 0xffffffff) >>> 0;
    const tail = Buffer.alloc(16);
    tail.writeUInt32LE(0x08074b50, 0);
    tail.writeUInt32LE(crcFinal, 4);
    tail.writeUInt32LE(csize, 8);
    tail.writeUInt32LE(usize, 12);
    await this._out(tail);
    this.entries.push({ nameBuf, crc: crcFinal, csize, usize, localOffset });
  }

  async finish() {
    const cdStart = this.offset;
    for (const e of this.entries) {
      const h = Buffer.alloc(46);
      h.writeUInt32LE(0x02014b50, 0);
      h.writeUInt16LE(20, 4);
      h.writeUInt16LE(20, 6);
      h.writeUInt16LE(FLAGS, 8);
      h.writeUInt16LE(8, 10);
      h.writeUInt16LE(this.dos.time, 12);
      h.writeUInt16LE(this.dos.date, 14);
      h.writeUInt32LE(e.crc, 16);
      h.writeUInt32LE(e.csize, 20);
      h.writeUInt32LE(e.usize, 24);
      h.writeUInt16LE(e.nameBuf.length, 28);
      h.writeUInt32LE(e.localOffset, 42);
      await this._out(Buffer.concat([h, e.nameBuf]));
    }
    const cdSize = this.offset - cdStart;
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(this.entries.length, 8);
    end.writeUInt16LE(this.entries.length, 10);
    end.writeUInt32LE(cdSize, 12);
    end.writeUInt32LE(cdStart, 16);
    await this._out(end);
  }
}

module.exports = { ZipWriter, crc32 };
