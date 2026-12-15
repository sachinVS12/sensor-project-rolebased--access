import { useEffect, useMemo, useState } from 'react';
import { toast } from '../utils/toast';
import { confirmDialog } from '../utils/confirm';
import { euiParam } from '../utils/ids';
import { pageClass } from '../utils/layout';

// Downlink page - two tabs: "Feed Data" (upload Excel/CSV per device) and "Queue" (the send form).
// What was sent and its status is on the Task page.
export default function DownlinkPage({ devices = [], isCollapsed, onOpenTask }) {
    const [tab, setTab] = useState('feed');

    // ---- Feed Data: per-device Excel / CSV upload ----
    const [feedDevice, setFeedDevice] = useState('');
    const [fileKey, setFileKey] = useState(0);          // resets the file input
    const [preview, setPreview] = useState(null);       // { fileName, rows, skipped }
    const [saved, setSaved] = useState([]);
    const [uploading, setUploading] = useState(false);

    const feedDeviceObj = devices.find(d => (d.devEui || '').toLowerCase() === feedDevice);

    const loadSaved = async (eui) => {
        if (!eui) { setSaved([]); return; }
        try {
            const res = await fetch(`/api/feed-data?devEui=${euiParam(eui)}`);
            setSaved(res.ok ? await res.json() : []);
        } catch (err) {
            setSaved([]);
        }
    };

    useEffect(() => {
        setPreview(null);
        setFileKey(k => k + 1);
        loadSaved(feedDevice);
    }, [feedDevice]);

    // Read the chosen Excel / CSV file in the browser and show a preview
    const handleFile = async (e) => {
        const file = e.target.files && e.target.files[0];
        setPreview(null);
        if (!file) return;
        try {
            // the spreadsheet reader is big: it is downloaded now, when a file is chosen, not with the page
            const XLSX = await import('xlsx');
            const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
            // first sheet that has data
            let grid = [];
            for (const name of wb.SheetNames) {
                const g = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '', raw: true })
                    .filter(r => r.some(c => String(c).trim() !== ''));
                if (g.length) { grid = g; break; }
            }
            if (!grid.length) throw new Error('The file has no data');

            // header row: find the "Frame Port" and "Purpose" columns, otherwise use columns 1 and 2
            const head = grid[0].map(c => String(c).trim().toLowerCase());
            let portCol = head.findIndex(h => /(frame\s*port|fport|^port$)/.test(h));
            let purposeCol = head.findIndex(h => /(purpose|description|name)/.test(h));
            let start = 0;
            if (portCol !== -1 && purposeCol !== -1) {
                start = 1;
            } else {
                portCol = 0; purposeCol = 1;
                if (isNaN(Number(grid[0][0]))) start = 1;      // first row is a header with other titles
            }

            const rows = [];
            const skipped = [];
            grid.slice(start).forEach((r, i) => {
                const lineNo = i + start + 1;
                const port = Number(r[portCol]);
                const purpose = String(r[purposeCol] ?? '').trim();
                if (!Number.isInteger(port) || port < 1 || port > 223) {
                    skipped.push(`Row ${lineNo}: invalid Frame Port "${r[portCol]}"`);
                } else if (!purpose) {
                    skipped.push(`Row ${lineNo}: Purpose is empty`);
                } else {
                    rows.push({ framePort: port, purpose });
                }
            });
            if (!rows.length) throw new Error('No valid rows found. Expected columns: Frame Port, Purpose');
            setPreview({ fileName: file.name, rows, skipped });
        } catch (err) {
            toast.error(err.message || 'Could not read the file');
            setFileKey(k => k + 1);
        }
    };

    const handleUploadSave = async () => {
        if (!feedDevice || !preview) return;
        setUploading(true);
        try {
            const res = await fetch('/api/feed-data', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ devEui: feedDevice, fileName: preview.fileName, rows: preview.rows })
            });
            const body = await res.json();
            if (!res.ok) throw new Error(body.error || 'Failed to save');
            toast.success(`Saved ${body.saved} row(s) for ${feedDeviceObj ? feedDeviceObj.deviceName : 'device'}${body.replaced ? ` (replaced ${body.replaced} earlier row(s))` : ''}.`);
            setPreview(null);
            setFileKey(k => k + 1);
            loadSaved(feedDevice);
        } catch (err) {
            toast.error(err.message);
        } finally {
            setUploading(false);
        }
    };

    const handleClearSaved = async () => {
        const ok = await confirmDialog({
            title: 'Delete saved data?',
            message: `All saved data for ${feedDeviceObj ? feedDeviceObj.deviceName : 'this device'} will be deleted.`,
            confirmText: 'Delete all'
        });
        if (!ok) return;
        try {
            const res = await fetch(`/api/feed-data?devEui=${euiParam(feedDevice)}`, { method: 'DELETE' });
            if (!res.ok) throw new Error('Failed to delete the saved data');
            toast.success('Saved data deleted.');
        } catch (err) {
            toast.error(err.message);
        }
        loadSaved(feedDevice);
    };

    // ---- Queue tab: send form ----
    const [devEui, setDevEui] = useState('');
    const [fPort, setFPort] = useState('');
    const [ports, setPorts] = useState([]);          // saved Feed Data rows for the selected device
    const [format, setFormat] = useState('hex');
    const [data, setData] = useState('');
    const [confirmed, setConfirmed] = useState(false);
    const [sending, setSending] = useState(false);

    // Fixed chunk size: every downlink carries at most 240 bytes
    const CHUNK_BYTES = 240;

    // Number of bytes the entered data will become (null if the data is not valid yet)
    const byteCount = useMemo(() => {
        const raw = data;
        if (!raw.trim()) return 0;
        try {
            if (format === 'hex') {
                const hex = raw.replace(/0x/gi, '').replace(/[\s:,-]/g, '');
                if (!/^[0-9a-fA-F]*$/.test(hex) || hex.length % 2 !== 0) return null;
                return hex.length / 2;
            }
            if (format === 'base64') {
                const b64 = raw.replace(/\s/g, '');
                if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 !== 0) return null;
                return atob(b64).length;
            }
            return new TextEncoder().encode(raw).length;
        } catch (err) {
            return null;
        }
    }, [data, format]);

    const chunkSizes = useMemo(() => {
        if (!byteCount) return [];
        const sizes = [];
        for (let left = byteCount; left > 0; left -= CHUNK_BYTES) sizes.push(Math.min(left, CHUNK_BYTES));
        return sizes;
    }, [byteCount]);

    // Load the Frame Ports saved (from the uploaded Excel) for the device chosen in the Queue tab
    useEffect(() => {
        setFPort('');
        setPorts([]);
        if (!devEui) return;
        let cancelled = false;
        fetch(`/api/feed-data?devEui=${euiParam(devEui)}`)
            .then(res => (res.ok ? res.json() : []))
            .then(rows => { if (!cancelled) setPorts(Array.isArray(rows) ? rows : []); })
            .catch(() => { if (!cancelled) setPorts([]); });
        return () => { cancelled = true; };
    }, [devEui, tab]);

    const handleSend = async () => {
        if (!devEui) return toast.error('Select a device');
        if (!fPort) return toast.error('Select an FPort');
        if (!data.trim()) return toast.error('Enter the data to send');

        setSending(true);
        try {
            const res = await fetch('/api/downlinks', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ devEui, fPort: Number(fPort), confirmed, format, data })
            });
            const body = await res.json();
            if (!res.ok) {
                const e = new Error(body.error || 'Failed to send downlink');
                e.saved = Array.isArray(body.downlinks) && body.downlinks.length > 0;   // saved as Failed on the Task page
                throw e;
            }
            setData('');
            const viewTask = onOpenTask ? { action: { label: 'View in Task', onClick: onOpenTask } } : {};
            toast.success(
                body.chunks > 1
                    ? `${body.totalBytes} bytes added to the queue as ${body.chunks} chunks (${body.downlinks.map(d => (d.data ? atob(d.data).length : 0)).join(' + ')} bytes). ChirpStack sends one chunk after each uplink of the device.`
                    : 'Downlink added to the queue. ChirpStack sends it after the device\'s next uplink.',
                viewTask
            );
        } catch (err) {
            toast.error(err.message, err.saved && onOpenTask ? { action: { label: 'View in Task', onClick: onOpenTask } } : {});
        } finally {
            setSending(false);
        }
    };

    // ---- styles ----
    const thClass = 'py-2.5 px-3 text-left bg-[color:var(--c-header)] text-[color:var(--c-on-header)] text-[14px]';
    const tdClass = 'py-2.5 px-3 border-b border-b-[color:var(--c-border)] text-[14px]';
    const labelClass = 'block mb-1.5 font-bold text-[color:var(--c-text)] text-[14px]';
    const inputClass = 'w-full p-2.5 rounded-[4px] border border-[color:var(--c-border)] text-[14px] box-border';

    return (
        <div className={pageClass(isCollapsed)}>
            <h2 className="mb-5">Downlink</h2>

            <div className="border-b border-b-[color:var(--c-border)] mb-5">
                <button className={`py-2.5 px-6 max-[480px]:px-3.5 cursor-pointer border-0 text-[15px] bg-transparent ${(tab === 'feed') ? 'border-b-3 border-b-[color:var(--c-accent2)]' : 'border-b-3 border-b-transparent'} ${(tab === 'feed') ? 'text-[color:var(--c-accent2)]' : 'text-[color:var(--c-text-2)]'} ${(tab === 'feed') ? 'font-bold' : 'font-normal'}`} onClick={() => setTab('feed')}>Feed Data</button>
                <button className={`py-2.5 px-6 max-[480px]:px-3.5 cursor-pointer border-0 text-[15px] bg-transparent ${(tab === 'queue') ? 'border-b-3 border-b-[color:var(--c-accent2)]' : 'border-b-3 border-b-transparent'} ${(tab === 'queue') ? 'text-[color:var(--c-accent2)]' : 'text-[color:var(--c-text-2)]'} ${(tab === 'queue') ? 'font-bold' : 'font-normal'}`} onClick={() => setTab('queue')}>Queue</button>
            </div>

            {tab === 'feed' && (
                <div className="max-w-[760px]">
                    <div className="bg-[color:var(--c-surface)] p-[25px] max-[480px]:p-4 rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)] mb-5">
                        <div className="mb-4.5">
                            <label className={labelClass}>Device</label>
                            <select className={inputClass} value={feedDevice} onChange={(e) => setFeedDevice(e.target.value)}>
                                <option value="">Select device</option>
                                {devices.map(d => (
                                    <option key={d.devEui} value={(d.devEui || '').toLowerCase()}>{d.deviceName}</option>
                                ))}
                            </select>
                            {devices.length === 0 && (
                                <p className="text-[12px] text-[color:var(--c-muted)] mt-1.5 mx-0 mb-0">No devices yet - create one in Device Creation first.</p>
                            )}
                        </div>

                        <div className="mb-3.5">
                            <label className={labelClass}>Upload file (Excel .xlsx / .xls or .csv)</label>
                            <input
                                key={fileKey}
                                type="file"
                                accept=".xlsx,.xls,.csv"
                                disabled={!feedDevice}
                                onChange={handleFile}
                                className="text-[14px]"
                            />
                            <p className="text-[12px] text-[color:var(--c-muted)] mt-1.5 mx-0 mb-0">
                                {feedDevice ? 'Two columns: "Frame Port" and "Purpose" (one row per port).' : 'Select a device first.'}
                            </p>
                        </div>

                        {preview && (
                            <div>
                                <p className="mt-0 mx-0 mb-2 text-[14px]">
                                    <strong>{preview.fileName}</strong> - {preview.rows.length} row(s) ready to save for <strong>{feedDeviceObj ? feedDeviceObj.deviceName : ''}</strong>
                                    {feedDevice && saved.length > 0 && <span className="text-[color:var(--c-warning)]"> (this replaces the {saved.length} row(s) already saved)</span>}
                                </p>
                                <div className="max-h-[220px] overflow-y-auto mb-2.5">
                                    <table className="w-full border-collapse">
                                        <thead><tr><th className={thClass}>Frame Port</th><th className={thClass}>Purpose</th></tr></thead>
                                        <tbody>
                                            {preview.rows.map((r, i) => (
                                                <tr key={i} className={`${i % 2 === 0 ? 'bg-[color:var(--c-surface)]' : 'bg-[color:var(--c-surface-2)]'}`}>
                                                    <td className={tdClass}>{r.framePort}</td>
                                                    <td className={tdClass}>{r.purpose}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                                {preview.skipped.length > 0 && (
                                    <div className="text-[12px] text-[color:var(--c-warning)] mb-2.5">
                                        Skipped {preview.skipped.length} row(s): {preview.skipped.slice(0, 5).join('; ')}{preview.skipped.length > 5 ? '...' : ''}
                                    </div>
                                )}
                                <button
                                    onClick={handleUploadSave}
                                    disabled={uploading}
                                    className={`py-2.5 px-6 text-white border-none rounded-[6px] font-bold mr-2.5 ${uploading ? 'bg-[#95a5a6]' : 'bg-[#27ae60]'} ${uploading ? 'cursor-default' : 'cursor-pointer'}`}
                                >{uploading ? 'Saving...' : 'Save to database'}</button>
                                <button
                                    onClick={() => { setPreview(null); setFileKey(k => k + 1); }}
                                    className="py-2.5 px-4.5 bg-[color:var(--c-surface)] text-[color:var(--c-text-2)] border border-[color:var(--c-border-strong)] rounded-[6px] cursor-pointer"
                                >Cancel</button>
                            </div>
                        )}
                    </div>

                    {feedDevice && (
                        <div className="bg-[color:var(--c-surface)] p-[25px] max-[480px]:p-4 rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)]">
                            <div className="flex justify-between items-center flex-wrap gap-2 mb-3">
                                <h3 className="m-0 min-w-0">Saved data - {feedDeviceObj ? feedDeviceObj.deviceName : ''}</h3>
                                {saved.length > 0 && (
                                    <button onClick={handleClearSaved} className="py-1.5 px-3.5 bg-[color:var(--c-surface)] text-[color:var(--c-danger)] border border-[color:var(--c-danger)] rounded-[6px] cursor-pointer text-[13px]">
                                        Clear all
                                    </button>
                                )}
                            </div>
                            <div className="overflow-x-auto">
                            <table className="w-full border-collapse">
                                <thead><tr><th className={thClass}>Frame Port</th><th className={thClass}>Purpose</th></tr></thead>
                                <tbody>
                                    {saved.length === 0 ? (
                                        <tr><td colSpan="2" className={`${tdClass} text-center text-[color:var(--c-muted)]`}>Nothing saved for this device yet</td></tr>
                                    ) : saved.map((r, i) => (
                                        <tr key={r._id} className={`${i % 2 === 0 ? 'bg-[color:var(--c-surface)]' : 'bg-[color:var(--c-surface-2)]'}`}>
                                            <td className={tdClass}>{r.framePort}</td>
                                            <td className={tdClass}>{r.purpose}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            </div>
                            {saved.length > 0 && saved[0].sourceFile && (
                                <p className="text-[12px] text-[color:var(--c-muted)] mt-2.5 mx-0 mb-0">From file: {saved[0].sourceFile}</p>
                            )}
                        </div>
                    )}
                </div>
            )}

            {tab === 'queue' && (
                <div className="bg-[color:var(--c-surface)] p-[25px] max-[480px]:p-4 rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)] max-w-[640px]">
                    <div className="mb-4.5">
                        <label className={labelClass}>Device</label>
                        <select className={inputClass} value={devEui} onChange={(e) => setDevEui(e.target.value)}>
                            <option value="">Select device</option>
                            {devices.map(d => (
                                <option key={d.devEui} value={(d.devEui || '').toLowerCase()}>{d.deviceName} ({d.devEui})</option>
                            ))}
                        </select>
                        {devices.length === 0 && (
                            <p className="text-[12px] text-[color:var(--c-muted)] mt-1.5 mx-0 mb-0">No devices yet - create one in Device Creation first.</p>
                        )}
                    </div>

                    <div className="flex gap-[15px] max-[560px]:flex-col mb-4.5">
                        <div className="flex-1">
                            <label className={labelClass}>FPort</label>
                            <select
                                className={inputClass}
                                value={fPort}
                                onChange={(e) => setFPort(e.target.value)}
                                disabled={!devEui || ports.length === 0}
                            >
                                <option value="">
                                    {!devEui ? 'Select device first' : ports.length === 0 ? 'No ports saved' : 'Select FPort'}
                                </option>
                                {ports.map(r => (
                                    <option key={r._id} value={String(r.framePort)}>{r.framePort} - {r.purpose}</option>
                                ))}
                            </select>
                            {devEui && ports.length === 0 && (
                                <p className="text-[12px] text-[color:var(--c-warning)] mt-1.5 mx-0 mb-0">
                                    Nothing saved for this device. Upload its Excel in the Feed Data tab first.
                                </p>
                            )}
                        </div>
                        <div className="flex-1">
                            <label className={labelClass}>Data format</label>
                            <select className={inputClass} value={format} onChange={(e) => setFormat(e.target.value)}>
                                <option value="hex">Hex</option>
                                <option value="text">Text</option>
                                <option value="base64">Base64</option>
                            </select>
                        </div>
                    </div>

                    <div className="mb-4.5">
                        <label className={labelClass}>Data</label>
                        <textarea
                            className={`${inputClass} min-h-[90px] [font-family:monospace]`}
                            value={data}
                            onChange={(e) => setData(e.target.value)}
                            placeholder={format === 'hex' ? 'e.g. 01 02 FF' : format === 'text' ? 'e.g. hello' : 'e.g. AQL/'}
                        />
                        <p className={`text-[12px] mt-1.5 mx-0 mb-0 ${byteCount === null ? 'text-[color:var(--c-danger)]' : 'text-[color:var(--c-muted)]'}`}>
                            {byteCount === null
                                ? `Not valid ${format} data yet`
                                : byteCount === 0
                                    ? `Each chunk holds ${CHUNK_BYTES} bytes. Longer data is split automatically.`
                                    : chunkSizes.length === 1
                                        ? `${byteCount} bytes - 1 chunk`
                                        : `${byteCount} bytes - ${chunkSizes.length} chunks (${chunkSizes.join(' + ')} bytes)`}
                        </p>
                    </div>

                    <label className="flex items-center gap-2 mb-5 text-[14px] cursor-pointer">
                        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                        Confirmed downlink (device must acknowledge)
                    </label>

                    <button
                        onClick={handleSend}
                        disabled={sending}
                        className={`py-[11px] px-7 text-[color:var(--c-on-accent)] border-none rounded-[6px] text-[15px] font-bold ${sending ? 'bg-[#95a5a6]' : 'bg-[color:var(--c-accent2)]'} ${sending ? 'cursor-default' : 'cursor-pointer'}`}
                    >
                        {sending ? 'Sending...' : (chunkSizes.length > 1 ? `Send Downlink (${chunkSizes.length} chunks)` : 'Send Downlink')}
                    </button>
                </div>
            )}

        </div>
    );
}
