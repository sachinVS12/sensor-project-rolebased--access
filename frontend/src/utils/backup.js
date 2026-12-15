// Settings > Database Backup: what can be backed up, and the calls to the server (API /api/backup).
export const BACKUP_ITEMS = [
    { key: 'gateways', label: 'Gateways', hint: 'Registered gateways' },
    { key: 'devices', label: 'Devices', hint: 'Registered devices (nodes)' },
    { key: 'admin', label: 'Admin', hint: 'Admin profile and theme (never the password)' },
    { key: 'receivedData', label: 'Received data', hint: 'Every uplink saved from the devices' },
];
export const BACKUP_KEYS = BACKUP_ITEMS.map((i) => i.key);

// the file formats of the download dropdown
export const BACKUP_FORMATS = [
    { key: 'json', label: 'JSON (.json)', hint: 'One file with everything you chose.' },
    { key: 'csv', label: 'CSV (.csv)', hint: 'For Excel. One .csv file for a single item; several items come as one .zip with a .csv per item.' },
];
export const DEFAULT_BACKUP_FORMAT = BACKUP_FORMATS[0].key;

// 0 -> "0 B", 1536 -> "1.5 KB", 5242880 -> "5.0 MB"; null (size not known) -> "-"
export function formatBytes(n) {
    if (n === null || n === undefined || !Number.isFinite(Number(n))) return '-';
    const v = Number(n);
    if (v < 1024) return `${v} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let x = v / 1024;
    let i = 0;
    while (x >= 1024 && i < units.length - 1) { x /= 1024; i++; }
    return `${x.toFixed(1)} ${units[i]}`;
}

// 1234567 -> "1,234,567"
export const formatCount = (n) => Number(n || 0).toLocaleString('en-US');

// "2026-12-05" -> "5 Dec" (the day is a UTC day, so it is shown as one in every time zone)
export function dayLabel(day) {
    const d = new Date(`${day}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? String(day) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

// the address of the download: only known keys, in the order of the list above, and a known format (the server refuses anything else)
export function backupUrl(keys, format = DEFAULT_BACKUP_FORMAT) {
    const chosen = BACKUP_KEYS.filter((k) => (keys || []).includes(k));
    const fmt = BACKUP_FORMATS.some((f) => f.key === format) ? format : DEFAULT_BACKUP_FORMAT;
    return `/api/backup/download?include=${chosen.join(',')}&format=${fmt}`;
}

// { ok: true, summary } or { ok: false, error }
export async function fetchBackupSummary() {
    try {
        const res = await fetch('/api/backup/summary');
        const body = await res.json().catch(() => ({}));
        if (!res.ok) return { ok: false, error: body.error || 'The database summary could not be loaded.' };
        return { ok: true, summary: body };
    } catch {
        return { ok: false, error: 'Could not reach the server.' };
    }
}
