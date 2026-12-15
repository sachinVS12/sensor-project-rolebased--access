// Tests for the styled .xlsx writer and the workbooks built from it. Run: node test/xlsx.test.js
import assert from 'node:assert';
import zlib from 'node:zlib';
import { crc32, excelSerial, buildXlsx, zipFiles, DATE_TIME_FORMAT } from '../src/utils/xlsxWriter.js';
import { applyPayloadEntry, payloadHistoryRows } from '../src/utils/payload.js';
import { entryWorkbookSheets, historyWorkbookSheets } from '../src/utils/exportPayloadHistory.js';

// read a zip back (central directory), checking every CRC and size
function readZip(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = bytes.length - 22;
    assert.strictEqual(dv.getUint32(eocd, true), 0x06054b50, 'end of central directory record');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const files = {};
    for (let i = 0; i < count; i++) {
        assert.strictEqual(dv.getUint32(p, true), 0x02014b50);
        const method = dv.getUint16(p + 10, true), crc = dv.getUint32(p + 16, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
        const nameLen = dv.getUint16(p + 28, true), extra = dv.getUint16(p + 30, true), comment = dv.getUint16(p + 32, true), local = dv.getUint32(p + 42, true);
        const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
        assert.strictEqual(dv.getUint32(local, true), 0x04034b50, 'local header of ' + name);
        const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
        const body = bytes.subarray(start, start + csize);
        const data = method === 8 ? new Uint8Array(zlib.inflateRawSync(body)) : body;
        assert.strictEqual(data.length, usize, 'size of ' + name);
        assert.strictEqual(crc32(data), crc, 'crc of ' + name);
        files[name] = { text: new TextDecoder().decode(data), method };
        p += 46 + nameLen + extra + comment;
    }
    return files;
}
const attr = (xml, tag, name) => (xml.match(new RegExp(`<${tag}[^>]*\\b${name}="([^"]*)"`)) || [])[1];

// ---- primitives ----
assert.strictEqual(crc32(new TextEncoder().encode('123456789')), 0xcbf43926, 'standard CRC-32 check value');
assert.strictEqual(crc32(new Uint8Array(0)), 0);
const d = new Date(2026, 10, 28, 10, 9, 2); // local time
assert.strictEqual(excelSerial(d), (Date.UTC(2026, 10, 28, 10, 9, 2) - Date.UTC(1899, 11, 30)) / 86400000, 'Excel shows the same local time as the app');
assert.strictEqual(excelSerial(new Date(1970, 0, 1)), 25569);
console.log('ok  crc32 + dates');

// ---- a small workbook, stored and compressed ----
const STYLE = { bold: true, color: 'FFFFFF', fill: '34495E', border: true, align: 'center' };
const sheets = [
    { name: 'First', rows: [
        [{ v: 'Title & <more>', s: STYLE }, 42, 3.5, d, null],
        [{ v: 'x', s: STYLE }, { f: 'SUM(B1:C1)', v: 45.5 }, { v: null, s: STYLE }, '  spaced  ', 'bad\u0001char'],
    ], widths: [20, 10], freeze: { rows: 1, cols: 1 }, rowHeights: { 1: 22 }, tabColor: '2E7D32', autoFilter: 'A1:E2' },
    { name: 'Second', rows: [['only']], freeze: { rows: 1 } },
];
for (const compress of [false, true]) {
    const z = readZip(await buildXlsx(sheets, { compress }));
    assert.deepStrictEqual(Object.keys(z), ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']);
    assert.ok(compress ? z['xl/worksheets/sheet1.xml'].method === 8 || z['xl/worksheets/sheet1.xml'].method === 0 : Object.values(z).every((f) => f.method === 0), compress ? 'compressed when it helps' : 'stored');
}
const z = readZip(await buildXlsx(sheets));
const ct = z['[Content_Types].xml'].text;
assert.ok(ct.includes('/xl/workbook.xml') && ct.includes('/xl/worksheets/sheet1.xml') && ct.includes('/xl/worksheets/sheet2.xml') && ct.includes('/xl/styles.xml'));
const wbx = z['xl/workbook.xml'].text;
assert.ok(wbx.includes('<sheet name="First" sheetId="1" r:id="rId1"/>') && wbx.includes('<sheet name="Second" sheetId="2" r:id="rId2"/>'));
assert.ok(wbx.includes('fullCalcOnLoad="1"'), 'Excel recalculates the formulas when the file is opened');
assert.ok(z['xl/_rels/workbook.xml.rels'].text.includes('Id="rId3"') && z['xl/_rels/workbook.xml.rels'].text.includes('styles.xml'));
const s1 = z['xl/worksheets/sheet1.xml'].text;
assert.ok(s1.includes('<dimension ref="A1:E2"/>'));
assert.ok(s1.includes('<tabColor rgb="FF2E7D32"/>'));
assert.ok(s1.includes('<pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/>'), 'freeze first row + first column');
assert.ok(s1.includes('<col min="1" max="1" width="20" customWidth="1"/><col min="2" max="2" width="10" customWidth="1"/>'));
assert.ok(s1.includes('<row r="1" ht="22" customHeight="1">'));
assert.ok(s1.includes('<autoFilter ref="A1:E2"/>'));
assert.ok(s1.includes('showGridLines="0"') && s1.includes('tabSelected="1"'));
assert.ok(s1.includes('t="inlineStr"><is><t xml:space="preserve">Title &amp; &lt;more&gt;</t></is>'), 'text is escaped');
assert.ok(s1.includes('<c r="B1"><v>42</v></c>') && s1.includes('<c r="C1"><v>3.5</v></c>'), 'numbers');
assert.ok(new RegExp(`<c r="D1" s="\\d+"><v>${excelSerial(d)}</v></c>`).test(s1), 'a Date is a number with a date format');
assert.ok(!s1.includes('r="E1"'), 'an empty cell without a style is not written');
assert.ok(/<c r="B2"><f>SUM\(B1:C1\)<\/f><v>45.5<\/v><\/c>/.test(s1), 'formula + its stored result');
assert.ok(/<c r="C2" s="\d+"\/>/.test(s1), 'an empty cell with a style keeps the style');
assert.ok(s1.includes('<t xml:space="preserve">  spaced  </t>'), 'spaces are kept');
assert.ok(s1.includes('>badchar</t>'), 'characters XML cannot hold are removed');
assert.ok(z['xl/worksheets/sheet2.xml'].text.includes('<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'), 'freeze the first row only');
// styles
const st = z['xl/styles.xml'].text;
assert.strictEqual(+attr(st, 'cellXfs', 'count'), (st.match(/<xf /g) || []).length - 1, 'cellXfs count = number of xf (minus the one in cellStyleXfs)');
assert.strictEqual(+attr(st, 'fonts', 'count'), (st.match(/<font>/g) || []).length);
assert.strictEqual(+attr(st, 'fills', 'count'), (st.match(/<fill>/g) || []).length);
assert.ok(st.indexOf('patternType="none"') < st.indexOf('patternType="gray125"') && st.indexOf('gray125') < st.indexOf('FF34495E'), 'fills 0 and 1 are the two required defaults');
assert.ok(st.includes('<fgColor rgb="FF34495E"/>') && st.includes('<color rgb="FFFFFFFF"/>') && st.includes('<b/>') && st.includes('name val="Arial"'));
assert.ok(st.includes(`<numFmt numFmtId="164" formatCode="${DATE_TIME_FORMAT}"/>`), 'date + time format');
assert.ok(st.includes('horizontal="center"'));
console.log('ok  workbook parts, cells, styles, freeze panes');

// styles are shared, not repeated
const many = await buildXlsx([{ name: 'S', rows: Array.from({ length: 500 }, (_, r) => [{ v: r, s: STYLE }, { v: 'a', s: { ...STYLE } }]) }]);
const xfs = readZip(many)['xl/styles.xml'].text.match(/<xf /g).length;
assert.strictEqual(xfs, 1 + 1 + 1, 'default + cellStyleXfs + ONE style for 1000 cells');
console.log('ok  styles are shared');

// ---- invalid input ----
await assert.rejects(() => buildXlsx([]), /at least one sheet/);
await assert.rejects(() => buildXlsx([{ name: 'a/b', rows: [] }]), /Invalid sheet name/);
await assert.rejects(() => buildXlsx([{ name: 'x'.repeat(32), rows: [] }]), /Invalid sheet name/);
await assert.rejects(() => buildXlsx([{ name: 'A', rows: [] }, { name: 'a', rows: [] }]), /different/);
const emptySheet = readZip(await buildXlsx([{ name: 'Empty', rows: [] }]));
assert.ok(emptySheet['xl/worksheets/sheet1.xml'].text.includes('<sheetData></sheetData>'));
const nan = readZip(await buildXlsx([{ name: 'N', rows: [[NaN, new Date('x'), Infinity, 7]] }]))['xl/worksheets/sheet1.xml'].text;
assert.ok(nan.includes('<c r="D1"><v>7</v></c>') && !nan.includes('NaN') && !nan.includes('Infinity'), 'NaN / invalid dates are never written');
console.log('ok  invalid input');

// ---- the real workbooks ----
const T = (n) => new Date(Date.UTC(2026, 10, 28, 10, 9, 2) + n * 25).toISOString();
const N = 4096, samples = Array.from({ length: N }, (_, i) => Math.round(2115 + 645 * Math.sin(i / 40)));
const sizes = Array.from({ length: 29 }, (_, i) => (i < 28 ? 142 : N - 28 * 142));
let pos = 0; const parts = sizes.map((n) => { const p = samples.slice(pos, pos + n); pos += n; return p; });
let h = applyPayloadEntry([], { kind: 'dataset', samples, min: 1470, max: 2760, avg: 2123.07, totalChunks: 29, battery: 3.3, chunks: parts.map((p, i) => ({ index: i, sampleCount: p.length, receivedAt: T(i) })) }, 't', '2026-11-28T10:09:02.000Z');
h = applyPayloadEntry(h, { kind: 'chunk', chunkSamples: [1800, 1900], receivedChunks: 1, totalChunks: 2, header: { chunk: 0 } }, 't', '2026-11-28T10:10:00.000Z');
const rows = payloadHistoryRows(h);
const dev = { deviceName: 'mohan', devEui: '50c6c10d19c40cce' };

const entrySheets = entryWorkbookSheets(rows[0], dev);
assert.deepStrictEqual(entrySheets.map((s) => s.name), ['Chunk values', 'Samples'], 'values come first');
assert.strictEqual(entrySheets[0].widths.length, 30); assert.ok(entrySheets[0].widths.slice(1).every((w) => w >= 21), 'wide enough for the date and time');
assert.deepStrictEqual(entrySheets[0].freeze, { cols: 1 });
const ez = readZip(await buildXlsx(entrySheets));
const g = ez['xl/worksheets/sheet1.xml'].text;
assert.ok(g.includes('<dimension ref="A1:AD158"/>'), '29 chunk columns B..AD, 16 + 142 rows');
assert.ok(g.includes('<f>COUNT(B12:AD12)</f><v>29</v>') && g.includes('<f>SUM(B14:AD14)</f><v>4096</v>'), 'Total chunks / Total samples formulas with their results');
assert.ok(g.includes('<c r="AD12" s=') && g.includes('<v>29</v>'), 'chunk 29 header');
assert.ok(/<c r="AD14" s="\d+"><v>120<\/v><\/c>/.test(g), 'last chunk holds 120 samples');
assert.ok(/<c r="B17" s="\d+"><v>2115<\/v><\/c>/.test(g), 'first value under chunk 1');
assert.ok(!/<c r="AD150"/.test(g) && /<c r="AC150"/.test(g), 'under the short last chunk the cells stay empty');
const es = ez['xl/styles.xml'].text;
for (const colour of ['FF34495E', 'FFEEF2F7', 'FFE6F4EA', 'FFE8F0FE', 'FFF8FAFC']) assert.ok(es.includes(colour), 'template colour ' + colour);
assert.ok(ez['xl/worksheets/sheet2.xml'].text.includes('<autoFilter ref="A1:F4097"/>'), 'Samples sheet has a filter over its 4096 rows');
assert.ok(ez['xl/worksheets/sheet2.xml'].text.includes('<dimension ref="A1:F4097"/>'));

const hs = historyWorkbookSheets(h, dev);
assert.deepStrictEqual(hs.map((s) => s.name), ['Summary', 'Chunks', 'Samples', 'Info']);
const hz = readZip(await buildXlsx(hs));
const sm = hz['xl/worksheets/sheet1.xml'].text;
assert.ok(sm.includes('<f>SUM(D2:D3)</f><v>30</v>') && sm.includes('<f>SUM(F2:F3)</f><v>4098</v>'), 'Summary totals: 29 + 1 chunks, 4096 + 2 samples');
assert.ok(hz['xl/worksheets/sheet2.xml'].text.includes('<f>COUNT(C2:C31)</f><v>30</v>'), 'Chunks sheet counts the same 30 chunks');
assert.ok(sm.includes('ySplit="1"'));
console.log('ok  entry + history workbooks');

// ---- the file is much smaller compressed, and works without CompressionStream too ----
const big = await buildXlsx(entrySheets);
const raw = await buildXlsx(entrySheets, { compress: false });
assert.ok(big.length < raw.length / 5, `compressed ${big.length} vs stored ${raw.length}`);
const saved = globalThis.CompressionStream; delete globalThis.CompressionStream;
const noCs = await buildXlsx(entrySheets);
globalThis.CompressionStream = saved;
assert.ok(Object.values(readZip(noCs)).every((f) => f.method === 0), 'no CompressionStream: stored, still a valid zip');
assert.strictEqual(readZip(noCs)['xl/worksheets/sheet1.xml'].text, g, 'same content either way');
console.log('ok  compression (' + big.length + ' bytes vs ' + raw.length + ' stored)');

console.log('xlsx writer: all checks passed');
