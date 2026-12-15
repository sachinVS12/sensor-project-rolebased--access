// A small .xlsx writer with NO dependencies. It exists because the Excel library the project already uses (SheetJS
// community edition) cannot write colours, fonts or borders, and the downloads should look like a finished template.
//
//   const bytes = await buildXlsx([
//     { name: 'Summary', rows: [[cell, cell, ...], ...], widths: [10, 22], freeze: { rows: 1, cols: 0 }, tabColor: '34495E' },
//   ]);
//
// A cell is a plain value (string, number, Date, null) or { v, f, s }:
//   v = value (string | number | Date | null)    f = Excel formula without "=", v is then its stored result
//   s = style: { bold, italic, color, size, fill, border, numFmt, align, wrap }   (colours are hex like '34495E')
// A cell with a style but no value is written as an empty styled cell (keeps its fill and borders).
import { excelColumn } from './payload.js';

const encoder = new TextEncoder();

// ── zip ───────────────────────────────────────────────────────────────────────────────────────

const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        table[n] = c >>> 0;
    }
    return table;
})();

export function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

// raw deflate through the browser's CompressionStream; null when it is not available (the file is then stored uncompressed)
async function deflateRaw(bytes) {
    if (typeof CompressionStream === 'undefined') return null;
    try {
        const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
        return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch {
        return null;
    }
}

// files: [{ name, data: Uint8Array }] -> zip file bytes
export async function zipFiles(files, { compress = true } = {}) {
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const chunks = [];
    const central = [];
    let offset = 0;

    for (const file of files) {
        const name = encoder.encode(file.name);
        const raw = file.data;
        let method = 0;
        let body = raw;
        if (compress) {
            const packed = await deflateRaw(raw);
            if (packed && packed.length < raw.length) { method = 8; body = packed; }
        }
        const crc = crc32(raw);

        const local = new DataView(new ArrayBuffer(30));
        local.setUint32(0, 0x04034b50, true);
        local.setUint16(4, 20, true);        // version needed
        local.setUint16(6, 0x0800, true);    // flags: UTF-8 names
        local.setUint16(8, method, true);
        local.setUint16(10, dosTime, true);
        local.setUint16(12, dosDate, true);
        local.setUint32(14, crc, true);
        local.setUint32(18, body.length, true);
        local.setUint32(22, raw.length, true);
        local.setUint16(26, name.length, true);
        local.setUint16(28, 0, true);
        chunks.push(new Uint8Array(local.buffer), name, body);

        const entry = new DataView(new ArrayBuffer(46));
        entry.setUint32(0, 0x02014b50, true);
        entry.setUint16(4, 20, true);        // version made by
        entry.setUint16(6, 20, true);        // version needed
        entry.setUint16(8, 0x0800, true);
        entry.setUint16(10, method, true);
        entry.setUint16(12, dosTime, true);
        entry.setUint16(14, dosDate, true);
        entry.setUint32(16, crc, true);
        entry.setUint32(20, body.length, true);
        entry.setUint32(24, raw.length, true);
        entry.setUint16(28, name.length, true);
        entry.setUint32(42, offset, true);   // offset of the local header
        central.push(new Uint8Array(entry.buffer), name);

        offset += 30 + name.length + body.length;
    }

    const centralSize = central.reduce((n, part) => n + part.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, offset, true);

    const all = [...chunks, ...central, new Uint8Array(end.buffer)];
    const out = new Uint8Array(all.reduce((n, part) => n + part.length, 0));
    let pos = 0;
    for (const part of all) { out.set(part, pos); pos += part.length; }
    return out;
}

// ── styles ────────────────────────────────────────────────────────────────────────────────────

const FONT_NAME = 'Arial';
const BORDER_COLOR = 'D0D7E2';
const BUILTIN_FORMATS = { General: 0, '0': 1, '0.00': 2 };
export const DATE_TIME_FORMAT = 'yyyy-mm-dd hh:mm:ss';

const xmlEscape = (s) => String(s)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '') // characters XML does not allow
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const argb = (hex) => `FF${String(hex).replace('#', '').toUpperCase()}`;

class StyleBook {
    constructor() {
        this.fonts = [this.fontXml({})];
        this.fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
        this.borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
        this.customFormats = [];
        this.xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
        this.byKey = new Map();      // style JSON -> xf index
        this.byObject = new WeakMap(); // style object -> xf index (shared style objects are looked up without JSON)
    }

    fontXml({ bold, italic, color, size }) {
        return `<font>${bold ? '<b/>' : ''}${italic ? '<i/>' : ''}<sz val="${size || 10}"/><color rgb="${argb(color || '000000')}"/><name val="${FONT_NAME}"/><family val="2"/></font>`;
    }

    pick(list, xml) {
        let i = list.indexOf(xml);
        if (i < 0) { list.push(xml); i = list.length - 1; }
        return i;
    }

    numFmtId(code) {
        if (!code) return 0;
        if (code in BUILTIN_FORMATS) return BUILTIN_FORMATS[code];
        let i = this.customFormats.indexOf(code);
        if (i < 0) { this.customFormats.push(code); i = this.customFormats.length - 1; }
        return 164 + i;
    }

    // style spec -> index into cellXfs
    index(spec) {
        if (!spec) return 0;
        if (typeof spec === 'object' && this.byObject.has(spec)) return this.byObject.get(spec);
        const key = JSON.stringify(spec);
        let idx = this.byKey.get(key);
        if (idx === undefined) {
            const fontId = this.pick(this.fonts, this.fontXml(spec));
            const fillId = spec.fill ? this.pick(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="${argb(spec.fill)}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
            const side = (n) => `<${n} style="thin"><color rgb="${argb(BORDER_COLOR)}"/></${n}>`;
            const borderId = spec.border ? this.pick(this.borders, `<border>${side('left')}${side('right')}${side('top')}${side('bottom')}<diagonal/></border>`) : 0;
            const numFmtId = this.numFmtId(spec.numFmt);
            const align = `<alignment vertical="center"${spec.align ? ` horizontal="${spec.align}"` : ''}${spec.wrap ? ' wrapText="1"' : ''}/>`;
            this.xfs.push(`<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${align}</xf>`);
            idx = this.xfs.length - 1;
            this.byKey.set(key, idx);
        }
        if (typeof spec === 'object') this.byObject.set(spec, idx);
        return idx;
    }

    xml() {
        const numFmts = this.customFormats.length
            ? `<numFmts count="${this.customFormats.length}">${this.customFormats.map((c, i) => `<numFmt numFmtId="${164 + i}" formatCode="${xmlEscape(c)}"/>`).join('')}</numFmts>`
            : '';
        return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${numFmts}<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts><fills count="${this.fills.length}">${this.fills.join('')}</fills><borders count="${this.borders.length}">${this.borders.join('')}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
    }
}

// ── sheets ────────────────────────────────────────────────────────────────────────────────────

// a JS Date as an Excel serial number; the time shown in Excel is the local time shown in the app
export function excelSerial(date) {
    return (date.getTime() - date.getTimezoneOffset() * 60000) / 86400000 + 25569;
}

const DATE_STYLE = { numFmt: DATE_TIME_FORMAT };

function normalize(cell) {
    if (cell === null || cell === undefined) return { v: null };
    if (cell instanceof Date) return { v: cell };
    if (typeof cell === 'object') return { v: cell.v ?? null, f: cell.f, s: cell.s };
    return { v: cell };
}

function sheetXml(sheet, styles) {
    const rows = sheet.rows;
    let maxCols = 0;
    for (const row of rows) if (row.length > maxCols) maxCols = row.length;
    const heights = sheet.rowHeights || {};

    const out = [];
    for (let r = 0; r < rows.length; r++) {
        const cells = [];
        const row = rows[r];
        for (let c = 0; c < row.length; c++) {
            const { v, f, s } = normalize(row[c]);
            const isDate = v instanceof Date;
            if (isDate && Number.isNaN(v.getTime())) continue;
            if ((v === null || v === '') && !s && !f) continue;
            const spec = isDate && (!s || !s.numFmt) ? { ...(s || {}), ...DATE_STYLE } : s;
            const style = spec ? ` s="${styles.index(spec)}"` : '';
            const ref = `${excelColumn(c + 1)}${r + 1}`;
            if (v === null || v === '') {
                cells.push(`<c r="${ref}"${style}/>`);
            } else if (typeof v === 'number' || isDate) {
                const n = isDate ? excelSerial(v) : v;
                if (!Number.isFinite(n)) { cells.push(`<c r="${ref}"${style}/>`); continue; }
                cells.push(f ? `<c r="${ref}"${style}><f>${xmlEscape(f)}</f><v>${n}</v></c>` : `<c r="${ref}"${style}><v>${n}</v></c>`);
            } else {
                cells.push(`<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${xmlEscape(v)}</t></is></c>`);
            }
        }
        const ht = heights[r + 1] ? ` ht="${heights[r + 1]}" customHeight="1"` : '';
        if (cells.length || ht) out.push(`<row r="${r + 1}"${ht}>${cells.join('')}</row>`);
    }

    const widths = sheet.widths || [];
    const cols = widths.length
        ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
        : '';

    const fr = (sheet.freeze && sheet.freeze.rows) || 0;
    const fc = (sheet.freeze && sheet.freeze.cols) || 0;
    let pane = '';
    if (fr || fc) {
        const topLeft = `${excelColumn(fc + 1)}${fr + 1}`;
        const active = fr && fc ? 'bottomRight' : fr ? 'bottomLeft' : 'topRight';
        const selections = fr && fc
            ? '<selection pane="topRight"/><selection pane="bottomLeft"/>'
            : '';
        pane = `<pane${fc ? ` xSplit="${fc}"` : ''}${fr ? ` ySplit="${fr}"` : ''} topLeftCell="${topLeft}" activePane="${active}" state="frozen"/>${selections}<selection pane="${active}" activeCell="${topLeft}" sqref="${topLeft}"/>`;
    }

    const lastRef = `${excelColumn(Math.max(1, maxCols))}${Math.max(1, rows.length)}`;
    const filter = sheet.autoFilter ? `<autoFilter ref="${sheet.autoFilter}"/>` : '';
    const tab = sheet.tabColor ? `<sheetPr><tabColor rgb="${argb(sheet.tabColor)}"/></sheetPr>` : '';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${tab}<dimension ref="A1:${lastRef}"/><sheetViews><sheetView workbookViewId="0" showGridLines="0"${sheet.selected ? ' tabSelected="1"' : ''}>${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${out.join('')}</sheetData>${filter}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup orientation="landscape"/></worksheet>`;
}

// sheets: [{ name, rows, widths?, freeze?, rowHeights?, tabColor?, autoFilter? }]  ->  .xlsx file bytes
export async function buildXlsx(sheets, { compress = true } = {}) {
    if (!sheets.length) throw new Error('A workbook needs at least one sheet');
    const styles = new StyleBook();
    const names = sheets.map((s) => s.name);
    names.forEach((n) => {
        if (!n || n.length > 31 || /[[\]:*?/\\]/.test(n)) throw new Error(`Invalid sheet name: ${n}`);
    });
    if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) throw new Error('Sheet names must be different');

    const sheetFiles = sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: encoder.encode(sheetXml({ ...s, selected: i === 0 }, styles)) }));

    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;
    const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
    const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${xmlEscape(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`;
    const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

    // styles are collected while the sheets are written, so styles.xml is produced last
    return zipFiles([
        { name: '[Content_Types].xml', data: encoder.encode(contentTypes) },
        { name: '_rels/.rels', data: encoder.encode(rootRels) },
        { name: 'xl/workbook.xml', data: encoder.encode(workbook) },
        { name: 'xl/_rels/workbook.xml.rels', data: encoder.encode(workbookRels) },
        { name: 'xl/styles.xml', data: encoder.encode(styles.xml()) },
        ...sheetFiles
    ], { compress });
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// saves bytes as a file download in the browser
export function downloadBytes(bytes, fileName, mime = XLSX_MIME) {
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}
