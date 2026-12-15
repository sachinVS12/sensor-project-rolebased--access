// Settings > Database Backup helpers (sizes, counts, day labels, the download address). Run: node test/backup.test.js
import assert from 'node:assert';
import { BACKUP_FORMATS, BACKUP_KEYS, backupUrl, dayLabel, formatBytes, formatCount } from '../src/utils/backup.js';

assert.deepStrictEqual(BACKUP_KEYS, ['gateways', 'devices', 'admin', 'receivedData']);

assert.strictEqual(formatBytes(0), '0 B');
assert.strictEqual(formatBytes(1023), '1023 B');
assert.strictEqual(formatBytes(1536), '1.5 KB');
assert.strictEqual(formatBytes(5 * 1024 * 1024), '5.0 MB');
assert.strictEqual(formatBytes(3.2 * 1024 ** 3), '3.2 GB');
for (const unknown of [null, undefined, NaN, 'x']) assert.strictEqual(formatBytes(unknown), '-', `${unknown} is not a size`);

assert.strictEqual(formatCount(1234567), '1,234,567');
assert.strictEqual(formatCount(undefined), '0');

assert.strictEqual(dayLabel('2026-12-05'), '5 Dec');
assert.strictEqual(dayLabel('2026-01-31'), '31 Jan');
assert.strictEqual(dayLabel('nonsense'), 'nonsense');

// the address lists only known items, always in the same order
assert.deepStrictEqual(BACKUP_FORMATS.map((f) => f.key), ['json', 'csv']);
assert.strictEqual(backupUrl(['receivedData', 'gateways']), '/api/backup/download?include=gateways,receivedData&format=json');
assert.strictEqual(backupUrl(BACKUP_KEYS, 'csv'), '/api/backup/download?include=gateways,devices,admin,receivedData&format=csv');
assert.strictEqual(backupUrl(['credentials', 'admin']), '/api/backup/download?include=admin&format=json');
assert.strictEqual(backupUrl(['admin'], 'xml'), '/api/backup/download?include=admin&format=json', 'an unknown format falls back to JSON');
assert.strictEqual(backupUrl([]), '/api/backup/download?include=&format=json');

console.log('backup (frontend): all checks passed');
