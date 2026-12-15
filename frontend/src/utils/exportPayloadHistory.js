import { payloadHistorySheets, payloadEntrySheets, payloadHistoryFileName } from './payload.js';
import { buildXlsx, downloadBytes, DATE_TIME_FORMAT } from './xlsxWriter.js';

// ── the look of the Excel files (same colours as the dashboard tables) ─────────────────────────
const NAVY = '34495E';      // header colour of the dashboard tables
const LABEL = 'EEF2F7';     // label column
const SOFT = 'F4F7FB';      // value labels
const BAND = 'F8FAFC';      // every second row
const TOTAL = 'E8F0FE';     // total rows

export const ST = {
    header: { bold: true, color: 'FFFFFF', fill: NAVY, border: true, align: 'center' },
    headerLeft: { bold: true, color: 'FFFFFF', fill: NAVY, border: true, align: 'left' },
    label: { bold: true, fill: LABEL, border: true, align: 'left' },
    labelSoft: { color: '64748B', fill: SOFT, border: true, align: 'left' },
    text: { border: true, align: 'left' },
    center: { border: true, align: 'center' },
    num: { border: true, align: 'right' },
    num2: { border: true, align: 'right', numFmt: '0.00' },
    date: { border: true, align: 'center', numFmt: DATE_TIME_FORMAT },
    dateLeft: { border: true, align: 'left', numFmt: DATE_TIME_FORMAT },
    total: { bold: true, fill: TOTAL, border: true, align: 'right' },
    totalLeft: { bold: true, fill: TOTAL, border: true, align: 'left' },
    note: { italic: true, color: '64748B', size: 9 },
    complete: { bold: true, color: '188038', fill: 'E6F4EA', border: true, align: 'center' },
    chunk: { bold: true, color: 'B06000', fill: 'FFF4E5', border: true, align: 'center' }
};
// the same styles with the light band colour, for every second row of long lists (shared objects, so they are cheap)
const BANDED = Object.fromEntries(Object.entries(ST).map(([k, v]) => [k, v.fill ? v : { ...v, fill: BAND }]));
const typeStyle = (type) => (type === 'Complete' ? ST.complete : type === 'Chunk' ? ST.chunk : ST.center);

// a data cell from payload.js ({ t, f, v } formula objects, Dates, numbers, text) with a style
const cell = (c, s) => (c && typeof c === 'object' && !(c instanceof Date) ? { v: c.v ?? null, f: c.f, s } : { v: c ?? null, s });

// a list with a header row, optional zebra bands and an optional total row: colStyles[i] = style name of column i
export function styleTable(aoa, colStyles, { totalRow = false, band = true } = {}) {
    return aoa.map((row, r) => {
        if (r === 0) return row.map((c) => cell(c, ST.header));
        if (totalRow && r === aoa.length - 1) return row.map((c, i) => cell(c, i === 0 ? ST.totalLeft : ST.total));
        const set = band && r % 2 === 0 ? BANDED : ST;
        return row.map((c, i) => {
            const name = colStyles[i] || 'center';
            if (name === 'type') return cell(c, typeStyle(c));
            return cell(c, set[name]);
        });
    });
}

// the "Chunk values" sheet: see payloadEntryGrid in payload.js for the layout
export function styleGrid(aoa) {
    const HEAD = 11; // index of the "Chunk #" row
    return aoa.map((row, r) => {
        if (r <= 9) { // details block: label + value
            const value = row[1];
            let s = ST.text;
            if (r === 3) s = ST.dateLeft;
            else if (r === 4) s = { ...typeStyle(value), align: 'left' };
            else if (r === 5 || r === 6) s = ST.totalLeft;
            else if (r === 9) s = { ...ST.num2, align: 'left' };
            return [cell(row[0], ST.label), cell(value, s)];
        }
        if (r === 10) return [cell(row[0], ST.note)];
        if (r === HEAD) return row.map((c, i) => cell(c, i === 0 ? ST.headerLeft : ST.header));
        if (r < HEAD + 5) { // Received at / Samples in chunk / Min / Max
            return row.map((c, i) => (i === 0 ? cell(c, ST.label) : cell(c, r === HEAD + 1 ? ST.date : ST.center)));
        }
        const set = r % 2 === 0 ? BANDED : ST; // value rows: a blank cell under a shorter chunk stays unstyled, so you can see where it ended
        return row.map((c, i) => (i === 0 ? cell(c, ST.labelSoft) : c === null || c === undefined ? null : cell(c, set.center)));
    });
}

export function styleInfo(aoa) {
    return aoa.map((row) => [cell(row[0], ST.label), cell(row[1], row[1] instanceof Date ? ST.dateLeft : ST.text)]);
}

const SUMMARY_COLS = ['center', 'date', 'type', 'center', 'center', 'num', 'num', 'num', 'num2', 'num'];
const CHUNKS_COLS = ['center', 'date', 'center', 'center', 'date', 'num', 'num', 'num', 'center', 'center'];
const SAMPLES_COLS = ['center', 'date', 'type', 'center', 'num', 'num'];

// ── the workbooks ─────────────────────────────────────────────────────────────────────────────
// (kept apart from the download so they can be tested without a browser)

export function historyWorkbookSheets(history, device) {
    const sheets = payloadHistorySheets(history, device);
    return [
        { name: 'Summary', rows: styleTable(sheets.summary, SUMMARY_COLS, { totalRow: true }), widths: [8, 22, 12, 9, 16, 10, 9, 9, 11, 10], freeze: { rows: 1 }, rowHeights: { 1: 22 }, tabColor: NAVY },
        { name: 'Chunks', rows: styleTable(sheets.chunks, CHUNKS_COLS, { totalRow: true }), widths: [9, 22, 9, 15, 22, 16, 9, 9, 14, 14], freeze: { rows: 1 }, rowHeights: { 1: 22 }, tabColor: '2E7D32' },
        { name: 'Samples', rows: styleTable(sheets.samples, SAMPLES_COLS), widths: [9, 22, 12, 9, 10, 10], freeze: { rows: 1 }, rowHeights: { 1: 22 }, autoFilter: `A1:F${sheets.samples.length}`, tabColor: '1A73E8' },
        { name: 'Info', rows: styleInfo(sheets.info), widths: [18, 26], tabColor: '94A3B8' }
    ];
}

export function entryWorkbookSheets(row, device) {
    const sheets = payloadEntrySheets(row, device);
    const chunkColumns = sheets.grid[11].length - 1; // the "Chunk #" row: label + one cell per chunk
    return [
        // 21 wide: the date and time (yyyy-mm-dd hh:mm:ss) must fit, or Excel shows ###
        { name: 'Chunk values', rows: styleGrid(sheets.grid), widths: [18, ...Array(chunkColumns).fill(21)], freeze: { cols: 1 }, rowHeights: { 12: 22 }, tabColor: NAVY },
        { name: 'Samples', rows: styleTable(sheets.samples, SAMPLES_COLS), widths: [9, 22, 12, 9, 10, 10], freeze: { rows: 1 }, rowHeights: { 1: 22 }, autoFilter: `A1:F${sheets.samples.length}`, tabColor: '1A73E8' }
    ];
}

// ── downloads ────────────────────────────────────────────────────────────────────────────────

// Downloads the whole Payload History of one device as an .xlsx file (sheets: Summary, Chunks, Samples, Info).
// Returns the file name, or null when there is nothing to export.
export async function exportPayloadHistoryXlsx(history, device) {
    if (!history || history.length === 0) return null;
    const bytes = await buildXlsx(historyWorkbookSheets(history, device));
    const fileName = payloadHistoryFileName(device);
    downloadBytes(bytes, fileName);
    return fileName;
}

// Downloads one entry (a row of payloadHistoryRows) as an .xlsx file ("Chunk values" + "Samples"). Returns the file name.
export async function exportPayloadEntryXlsx(row, device) {
    if (!row) return null;
    const bytes = await buildXlsx(entryWorkbookSheets(row, device));
    const fileName = payloadHistoryFileName(device, new Date(), row.no);
    downloadBytes(bytes, fileName);
    return fileName;
}
