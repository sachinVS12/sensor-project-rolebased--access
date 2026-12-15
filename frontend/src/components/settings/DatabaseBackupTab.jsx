import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '../../utils/toast';
import { BACKUP_FORMATS, BACKUP_ITEMS, BACKUP_KEYS, DEFAULT_BACKUP_FORMAT, backupUrl, fetchBackupSummary, formatBytes, formatCount } from '../../utils/backup';
import { CHART_COLORS, DayAreaChart, HBarChart, ShareDonut } from '../charts/BackupCharts';
import { CARD } from '../../utils/layout';

// Settings > Database Backup: what is in the database (gateways, devices, admin, received data) with charts,
// and a download of the chosen parts as one JSON file. Data: GET /api/backup/summary, GET /api/backup/download.
const DatabaseIcon = () => (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <ellipse cx="12" cy="5" rx="8" ry="3" />
        <path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5" />
        <path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
    </svg>
);
const DownloadIcon = () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
);
const RefreshIcon = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polyline points="23 4 23 10 17 10" />
        <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
    </svg>
);

const CARD_PAD = 'p-5.5 max-[480px]:p-4';
const TH = 'p-3 text-left bg-[color:var(--c-header)] text-[color:var(--c-on-header)] text-[14px] whitespace-nowrap';
const TD = 'p-3 border-b border-b-[color:var(--c-border)] text-[14px]';

export default function DatabaseBackupTab() {
    const [summary, setSummary] = useState(null);
    const [loading, setLoading] = useState(true);
    const [selected, setSelected] = useState(BACKUP_KEYS);   // everything is chosen to start with
    const [format, setFormat] = useState(DEFAULT_BACKUP_FORMAT);   // the file type: JSON or CSV
    const [busy, setBusy] = useState(false);
    const alive = useRef(true);

    const load = useCallback(async () => {
        setLoading(true);
        const r = await fetchBackupSummary();
        if (!alive.current) return null;
        setLoading(false);
        if (r.ok) setSummary(r.summary);
        else toast.error(r.error);
        return r;
    }, []);

    useEffect(() => {
        alive.current = true;
        load();
        return () => { alive.current = false; };
    }, [load]);

    const toggle = (key) => setSelected((s) => (s.includes(key) ? s.filter((k) => k !== key) : [...s, key]));

    const download = async () => {
        if (selected.length === 0) { toast.warning('Choose at least one item to back up.'); return; }
        setBusy(true);
        const r = await load();   // also proves the session is still valid, so the file is never an error message
        if (!r || !r.ok) { setBusy(false); return; }
        const a = document.createElement('a');
        a.href = backupUrl(selected, format);
        a.download = '';   // the server names the file (sensors-backup-<date>.json / .csv / .zip)
        document.body.appendChild(a);
        a.click();
        a.remove();
        toast.success('The backup download has started.');
        setTimeout(() => { if (alive.current) setBusy(false); }, 1500);
    };

    const byKey = (key) => (summary ? summary.items.find((i) => i.key === key) : null);
    const chosen = summary ? summary.items.filter((i) => selected.includes(i.key)) : [];
    const chosenRecords = chosen.reduce((a, i) => a + i.count, 0);
    const chosenBytes = chosen.some((i) => i.sizeBytes === null) ? null : chosen.reduce((a, i) => a + i.sizeBytes, 0);

    return (
        <div className="min-w-0" aria-busy={loading}>
            <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                    <div className="flex items-center gap-2.5 text-[color:var(--c-accent2)]">
                        <DatabaseIcon />
                        <h3 className="m-0 text-[20px] max-[480px]:text-[18px] font-bold text-[color:var(--c-text)]">Database Backup</h3>
                    </div>
                    <p className="mt-1 mx-0 mb-0 text-[16px] max-[480px]:text-[14px] text-[color:var(--c-muted)]">See what is stored, then download a backup of it.</p>
                </div>
                <button
                    type="button"
                    onClick={load}
                    disabled={loading}
                    className="inline-flex items-center gap-2 h-10 py-0 px-4 font-[inherit] text-[14px] font-semibold text-[color:var(--c-text)] bg-[color:var(--c-tint)] border border-[color:var(--c-border)] rounded-[2px] cursor-pointer hover:border-[color:var(--c-accent2)] disabled:opacity-[0.65] disabled:cursor-default"
                >
                    <RefreshIcon /> Refresh
                </button>
            </div>
            <hr className="mt-4 mx-0 mb-5 border-0 border-t border-t-[color:var(--c-border)]" />

            {!summary ? (
                <p className="text-[color:var(--c-muted)]">{loading ? 'Loading...' : 'The database summary could not be loaded. Press Refresh to try again.'}</p>
            ) : (
                <>
                    <div className="grid [grid-template-columns:repeat(auto-fit,_minmax(min(170px,_100%),_1fr))] gap-4 mb-5">
                        {BACKUP_ITEMS.map((it) => {
                            const row = byKey(it.key);
                            return (
                                <div key={it.key} className={`${CARD} overflow-hidden`}>
                                    <svg className="block w-full h-1" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true"><rect width="1" height="1" fill={CHART_COLORS[it.key]} /></svg>
                                    <div className={CARD_PAD}>
                                        <div className="text-[13px] text-[color:var(--c-text-2)] mb-2">{it.label}</div>
                                        <div className="text-[34px] max-[480px]:text-[28px] font-bold text-[color:var(--c-text)]">{formatCount(row.count)}</div>
                                        <div className="text-[12px] text-[color:var(--c-muted)] mt-1">{formatBytes(row.sizeBytes)}</div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    <div className="grid [grid-template-columns:repeat(auto-fit,_minmax(min(380px,_100%),_1fr))] gap-4 mb-5">
                        <div className={`${CARD} ${CARD_PAD}`}>
                            <h4 className="mt-0 mx-0 mb-3.5 text-[16px]">Received data per day (last {summary.windowDays} days)</h4>
                            <DayAreaChart points={summary.receivedPerDay} color={CHART_COLORS.receivedData} />
                        </div>
                        <div className={`${CARD} ${CARD_PAD}`}>
                            <h4 className="mt-0 mx-0 mb-3.5 text-[16px]">Data size by item</h4>
                            <ShareDonut
                                centerLabel="stored"
                                slices={BACKUP_ITEMS.map((it) => ({ label: it.label, value: byKey(it.key).sizeBytes || 0, color: CHART_COLORS[it.key] }))}
                            />
                        </div>
                        <div className={`${CARD} ${CARD_PAD}`}>
                            <h4 className="mt-0 mx-0 mb-3.5 text-[16px]">Received data per gateway (last {summary.windowDays} days)</h4>
                            <HBarChart items={summary.receivedPerGateway} color={CHART_COLORS.gateways} emptyText="No gateway has forwarded data in this period" />
                        </div>
                        <div className={`${CARD} ${CARD_PAD}`}>
                            <h4 className="mt-0 mx-0 mb-3.5 text-[16px]">Received data per device (last {summary.windowDays} days)</h4>
                            <HBarChart items={summary.receivedPerDevice} color={CHART_COLORS.devices} emptyText="No device has sent data in this period" />
                        </div>
                    </div>

                    <div className={`${CARD} ${CARD_PAD}`}>
                        <h4 className="mt-0 mx-0 mb-1 text-[16px]">Create a backup</h4>
                        <p className="mt-0 mx-0 mb-3.5 text-[13px] text-[color:var(--c-muted)]">
                            Choose what goes into the backup and the file type, then download it to this computer. Passwords are never part of a backup.
                        </p>
                        <div className="overflow-x-auto [-webkit-overflow-scrolling:touch] [overscroll-behavior-x:contain]">
                            <table className="w-full min-w-[560px] border-collapse">
                                <thead>
                                    <tr>
                                        <th className={`${TH} w-12`}><span className="sr-only">Include</span></th>
                                        <th className={TH}>Item</th>
                                        <th className={TH}>Records</th>
                                        <th className={TH}>Data size</th>
                                        <th className={TH}>Latest entry</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {BACKUP_ITEMS.map((it, i) => {
                                        const row = byKey(it.key);
                                        return (
                                            <tr key={it.key} className={i % 2 === 0 ? 'bg-[color:var(--c-surface)]' : 'bg-[color:var(--c-surface-2)]'}>
                                                <td className={TD}>
                                                    <input
                                                        type="checkbox"
                                                        className="w-4.5 h-4.5 cursor-pointer accent-[color:var(--c-accent)]"
                                                        checked={selected.includes(it.key)}
                                                        onChange={() => toggle(it.key)}
                                                        aria-label={`Include ${it.label} in the backup`}
                                                    />
                                                </td>
                                                <td className={TD}>
                                                    <div className="font-semibold">{it.label}</div>
                                                    <div className="text-[12px] text-[color:var(--c-muted)]">{it.hint}</div>
                                                </td>
                                                <td className={TD}>{formatCount(row.count)}</td>
                                                <td className={TD}>{formatBytes(row.sizeBytes)}</td>
                                                <td className={TD}>{row.latest ? new Date(row.latest).toLocaleString() : '-'}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                        <div className="flex items-end justify-between gap-4 flex-wrap mt-5">
                            <div className="min-w-0 text-[14px] text-[color:var(--c-text-2)]" aria-live="polite">
                                {selected.length === 0
                                    ? 'Nothing chosen yet.'
                                    : `${formatCount(chosenRecords)} record${chosenRecords === 1 ? '' : 's'} chosen, about ${formatBytes(chosenBytes)} of data.`}
                            </div>
                            <div className="flex items-end gap-3 flex-wrap max-[480px]:w-full">
                                <div className="max-[480px]:w-full">
                                    <label htmlFor="backup-format" className="block mb-1.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[color:var(--c-muted)]">Download format</label>
                                    <select
                                        id="backup-format"
                                        value={format}
                                        onChange={(e) => setFormat(e.target.value)}
                                        className="block w-44 max-[480px]:w-full h-10 py-0 px-3 m-0 box-border border border-[color:var(--c-border)] rounded-[4px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface-2)] outline-none cursor-pointer focus:border-[color:var(--c-accent2)]"
                                    >
                                        {BACKUP_FORMATS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                                    </select>
                                </div>
                                <button
                                    type="button"
                                    onClick={download}
                                    disabled={busy || loading || selected.length === 0}
                                    className="inline-flex items-center justify-center gap-2 h-10 py-0 px-6 max-[480px]:w-full font-[inherit] text-[13px] font-bold uppercase tracking-[0.05em] text-[color:var(--c-on-accent)] bg-[color:var(--c-accent)] border-none rounded-[4px] cursor-pointer hover:bg-[color:var(--c-accent-hover)] disabled:opacity-[0.65] disabled:cursor-default"
                                >
                                    <DownloadIcon /> {busy ? 'Preparing...' : 'Download Backup'}
                                </button>
                            </div>
                        </div>
                        <p className="mt-3 mx-0 mb-0 text-[12px] text-[color:var(--c-muted)]">{BACKUP_FORMATS.find((f) => f.key === format).hint}</p>
                    </div>
                </>
            )}
        </div>
    );
}
