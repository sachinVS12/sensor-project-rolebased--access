import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from '../utils/toast';
import { copyText } from '../utils/keys';
import { readEventStream } from '../utils/sse';
import { sameId } from '../utils/ids';
import { pageClass } from '../utils/layout';

// Analysis page - pick a Gateway, then an Application, then a Device.
// Each dropdown narrows the next one: applications are the ones that have devices on the chosen gateway,
// devices are the ones in the chosen application (and on the chosen gateway).
// Once an application is chosen, the LoRaWAN frames ChirpStack records for its devices (the "LoRaWAN frames" tab of a
// device in the ChirpStack UI) are listed live; with a device chosen, only that device's frames.
const MAX_FRAMES = 500;
const sleep = (ms, signal) => new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
});

const pad = (n) => String(n).padStart(2, '0');
const fmtTime = (iso) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

// blue pill for uplinks (like the ChirpStack UI), green for downlinks
const pillColor = (f) => (f.direction === 'downlink' ? '#16a34a' : '#1677ff');

// the "Key: value" chips of a row: what ChirpStack sends (DevAddr, DevEUI, ...), then FCnt, FPort, gateway, signal and
// radio settings when they are not in there already
const chipsOf = (f, name) => {
    const chips = f.properties.map((p) => [p.key, p.value]);
    const has = (k) => chips.some(([key]) => key.toLowerCase() === k.toLowerCase());
    const add = (k, v) => { if (v !== null && v !== undefined && v !== '' && !has(k)) chips.push([k, String(v)]); };
    if (name) add('Device', name);
    if (f.devAddr) add('DevAddr', f.devAddr);
    add('FCnt', f.fCnt);
    add('FPort', f.fPort);
    if (f.gateways.length) add('Gateway', f.gateways[0].id + (f.gateways.length > 1 ? ` +${f.gateways.length - 1}` : ''));
    const g = f.gateways.find((x) => x.rssi !== null);
    if (g) {
        add('RSSI', `${g.rssi} dBm`);
        if (g.snr !== null) add('SNR', `${g.snr} dB`);
    }
    if (f.radio.frequency) add('Frequency', `${(f.radio.frequency / 1e6).toFixed(1)} MHz`);
    if (f.radio.spreadingFactor) add('SF', `${f.radio.spreadingFactor}${f.radio.bandwidth ? ` / ${f.radio.bandwidth / 1000} kHz` : ''}`);
    return chips;
};

const slug = (v) => String(v || '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
const frameJson = (f) => JSON.stringify(f, null, 2);

// downloads ONE frame as its own .json file
const downloadFrame = (f, name) => {
    const stamp = String(f.time || '').replace(/[:.]/g, '-');
    const parts = ['frame', slug(f.type), slug(name || f.devEui), f.fCnt !== null && f.fCnt !== undefined ? `fcnt-${f.fCnt}` : '', slug(stamp)].filter(Boolean);
    const blob = new Blob([frameJson(f)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${parts.join('_')}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
};

// colours the JSON text (keys, strings, numbers, true/false/null) without any extra package
function JsonView({ value }) {
    const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
    const re = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;
    const out = [];
    let last = 0;
    let m;
    let n = 0;
    while ((m = re.exec(text)) !== null) {
        if (m.index > last) out.push(text.slice(last, m.index));
        let color = '#fbbf24';                                  // numbers
        if (m[1]) color = m[2] ? '#7dd3fc' : '#86efac';         // keys / strings
        else if (m[3]) color = '#f9a8d4';                       // true false null
        out.push(<span key={n++} style={{ color: color }}>{m[1] ? m[1] : m[0]}</span>);
        if (m[2]) out.push(m[2]);
        last = re.lastIndex;
    }
    if (last < text.length) out.push(text.slice(last));
    return <>{out}</>;
}

function DownloadIcon({ size = 18 }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3v12" />
            <path d="m7 10 5 5 5-5" />
            <path d="M5 21h14" />
        </svg>
    );
}

// The popup that opens when a frame type (e.g. UnconfirmedDataUp) is clicked
function FrameModal({ frame, name, index, total, onClose, onPrev, onNext }) {
    const [copied, setCopied] = useState(false);
    const closeRef = useRef(null);

    useEffect(() => {
        const onKey = (e) => {
            if (e.key === 'Escape') onClose();
            else if (e.key === 'ArrowLeft') onPrev();
            else if (e.key === 'ArrowRight') onNext();
        };
        window.addEventListener('keydown', onKey);
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';            // the page behind does not scroll
        if (closeRef.current) closeRef.current.focus();
        return () => {
            window.removeEventListener('keydown', onKey);
            document.body.style.overflow = prevOverflow;
        };
    }, [onClose, onPrev, onNext]);

    useEffect(() => { setCopied(false); }, [frame.id]);

    const details = chipsOf(frame, name);
    const copy = async () => {
        // copyText also works on plain http://<server IP> pages, where the browser clipboard API is missing
        if (await copyText(frameJson(frame))) {
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
        } else {
            toast.error('Could not copy to the clipboard');
        }
    };

    return (
        <div
            onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
            className="fixed inset-0 z-[2000] bg-[color:rgba(15,23,42,0.55)] flex items-center justify-center p-6 max-[480px]:p-2"
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label={`${frame.type} frame details`}
                className="w-[min(920px,_100%)] max-h-full flex flex-col bg-[color:var(--c-surface)] rounded-[14px] [box-shadow:0_25px_60px_rgba(0,0,0,0.35)] overflow-hidden"
            >
                <div className="flex items-center gap-3.5 py-4.5 px-5.5 border-b border-b-[color:var(--c-border)] flex-wrap">
                    <span className="py-1.5 px-4 rounded-[18px] text-white text-[16px] font-semibold" style={{ backgroundColor: pillColor(frame) }}>{frame.type}</span>
                    <span className="py-[3px] px-2.5 rounded-[6px] bg-[color:var(--c-surface-2)] text-[color:var(--c-text-2)] text-[12px] font-bold [letter-spacing:0.04em] uppercase">
                        {frame.direction === 'downlink' ? 'Downlink' : 'Uplink'}
                    </span>
                    <span className="text-[color:var(--c-text-2)] text-[14px]">{fmtTime(frame.time)}</span>
                    <span className="flex-1" />
                    <span className="text-[color:var(--c-muted)] text-[13px]">{index + 1} of {total}</span>
                    <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" title="Close (Esc)"
                        className="w-8.5 h-8.5 rounded-[8px] border-none bg-[color:var(--c-surface-2)] text-[color:var(--c-text)] text-[20px] leading-[1] cursor-pointer">
                        ×
                    </button>
                </div>

                <div className="py-5 px-5.5 overflow-auto flex flex-col gap-5">
                    {details.length > 0 && (
                        <section>
                            <h4 className="mt-0 mx-0 mb-2.5 text-[13px] text-[color:var(--c-muted)] uppercase [letter-spacing:0.05em]">Details</h4>
                            <div className="grid [grid-template-columns:repeat(auto-fill,_minmax(min(190px,_100%),_1fr))] gap-2.5">
                                {details.map(([k, v]) => (
                                    <div key={k} className="py-2.5 px-3 border border-[color:var(--c-border)] rounded-[8px] bg-[color:var(--c-surface-2)] min-w-0">
                                        <div className="text-[12px] text-[color:var(--c-muted)] mb-[3px]">{k}</div>
                                        <div className="text-[14px] text-[color:var(--c-text)] font-semibold [font-family:ui-monospace,_SFMono-Regular,_Menlo,_Consolas,_monospace] break-all">{v}</div>
                                    </div>
                                ))}
                            </div>
                        </section>
                    )}

                    <section>
                        <h4 className="mt-0 mx-0 mb-2.5 text-[13px] text-[color:var(--c-muted)] uppercase [letter-spacing:0.05em]">Frame data (JSON)</h4>
                        <pre className="m-0 max-h-[340px] overflow-auto text-[13px] leading-[1.55] bg-[#0f172a] text-[#e2e8f0] py-3.5 px-4 rounded-[10px] whitespace-pre-wrap [word-break:break-word] [font-family:ui-monospace,_SFMono-Regular,_Menlo,_Consolas,_monospace]">
                            <JsonView value={frame.body} />
                        </pre>
                    </section>
                </div>

                <div className="flex items-center gap-2.5 py-3.5 px-5.5 border-t border-t-[color:var(--c-border)] bg-[color:var(--c-surface-2)] flex-wrap">
                    <button type="button" className={`inline-flex items-center gap-2 py-[9px] px-4 rounded-[8px] border border-[color:var(--c-border-strong)] bg-[color:var(--c-surface)] text-[color:var(--c-text)] text-[14px] font-semibold cursor-pointer ${index <= 0 ? 'opacity-[0.45]' : 'opacity-100'}`} onClick={onPrev} disabled={index <= 0} title="Newer frame (←)">← Newer</button>
                    <button type="button" className={`inline-flex items-center gap-2 py-[9px] px-4 rounded-[8px] border border-[color:var(--c-border-strong)] bg-[color:var(--c-surface)] text-[color:var(--c-text)] text-[14px] font-semibold cursor-pointer ${index >= total - 1 ? 'opacity-[0.45]' : 'opacity-100'}`} onClick={onNext} disabled={index >= total - 1} title="Older frame (→)">Older →</button>
                    <span className="flex-1" />
                    <button type="button" className="inline-flex items-center gap-2 py-[9px] px-4 rounded-[8px] border border-[color:var(--c-border-strong)] bg-[color:var(--c-surface)] text-[color:var(--c-text)] text-[14px] font-semibold cursor-pointer" onClick={copy}>{copied ? 'Copied ✓' : 'Copy JSON'}</button>
                    <button type="button" className="inline-flex items-center gap-2 py-[9px] px-4 rounded-[8px] border text-[14px] font-semibold cursor-pointer bg-[#1677ff] border-[#1677ff] text-white" onClick={() => downloadFrame(frame, name)}>
                        <DownloadIcon size={16} /> Download this frame
                    </button>
                </div>
            </div>
        </div>
    );
}

export default function AnalysisPage({ isCollapsed }) {
    const [gateways, setGateways] = useState([]);
    const [applications, setApplications] = useState([]);
    const [devices, setDevices] = useState([]);
    const [loading, setLoading] = useState(true);

    const [gatewayId, setGatewayId] = useState('');       // '' = all gateways
    const [applicationId, setApplicationId] = useState(''); // '' = all applications
    const [devEui, setDevEui] = useState('');              // '' = all devices

    // frames
    const [frames, setFrames] = useState([]);
    const [stream, setStream] = useState({ state: 'idle', message: '' });   // idle | connecting | live | error
    const [notice, setNotice] = useState('');
    const [problems, setProblems] = useState({});          // devEui -> message of a device whose frames cannot be read
    const [direction, setDirection] = useState('all');     // all | uplink | downlink
    const [paused, setPaused] = useState(false);
    const [openId, setOpenId] = useState('');           // the frame shown in the popup
    const pausedRef = useRef(false);
    const heldRef = useRef([]);                           // frames that arrive while paused, shown again on Resume
    const [heldCount, setHeldCount] = useState(0);

    useEffect(() => {
        let cancelled = false;
        const load = async () => {
            setLoading(true);
            try {
                const [gRes, aRes, dRes] = await Promise.all([
                    fetch('/api/gateways'),
                    fetch('/api/applications').catch(() => null),
                    fetch('/api/nodes')
                ]);
                const g = await gRes.json().catch(() => []);
                const d = await dRes.json().catch(() => []);
                if (!gRes.ok) throw new Error(g.error || 'Failed to load gateways');
                if (!dRes.ok) throw new Error(d.error || 'Failed to load devices');
                let a = [];
                if (aRes) {
                    const body = await aRes.json().catch(() => []);
                    if (aRes.ok && Array.isArray(body)) a = body;
                    else toast.error((body && body.error) || 'Failed to load applications');
                }
                if (cancelled) return;
                setGateways(Array.isArray(g) ? g : []);
                setApplications(a);
                setDevices(Array.isArray(d) ? d : []);
            } catch (err) {
                if (!cancelled) toast.error(err.message || 'Failed to load analysis data');
            } finally {
                if (!cancelled) setLoading(false);
            }
        };
        load();
        return () => { cancelled = true; };
    }, []);

    // LoRaWAN frames from ChirpStack: opened when an application is chosen, reopened when the device changes
    useEffect(() => {
        setFrames([]);
        setNotice('');
        setProblems({});
        setOpenId('');
        setPaused(false);
        pausedRef.current = false;
        heldRef.current = [];
        setHeldCount(0);
        if (!applicationId) {
            setStream({ state: 'idle', message: '' });
            return undefined;
        }
        const ac = new AbortController();
        const seen = new Set();   // ChirpStack repeats its recent history when the stream is reopened
        const qs = new URLSearchParams({ applicationId });
        if (devEui) qs.set('devEui', devEui);

        const onEvent = (event, data) => {
            if (event === 'frame') {
                if (seen.has(data.id)) return;
                seen.add(data.id);
                if (seen.size > 5000) seen.delete(seen.values().next().value);   // do not grow forever
                if (pausedRef.current) {
                    // Pause only freezes the list: the frames that arrive meanwhile are kept and appear on Resume
                    heldRef.current = [data, ...heldRef.current].slice(0, MAX_FRAMES);
                    setHeldCount(heldRef.current.length);
                    return;
                }
                setFrames((prev) => [data, ...prev].slice(0, MAX_FRAMES));
            } else if (event === 'status') {
                setProblems((prev) => ({ ...prev, [data.devEui]: data.state === 'listening' ? null : (data.message || 'Problem reading the frames') }));
            } else if (event === 'notice') {
                setNotice(data.message || '');
            }
        };

        (async () => {
            let wait = 3000;
            while (!ac.signal.aborted) {
                setStream({ state: 'connecting', message: '' });
                try {
                    const res = await fetch(`/api/analysis/frames?${qs}`, { signal: ac.signal, headers: { Accept: 'text/event-stream' } });
                    if (!res.ok) {
                        const body = await res.json().catch(() => ({}));
                        const err = new Error(body.error || `Server answered ${res.status}`);
                        err.fatal = [400, 404, 503].includes(res.status);
                        throw err;
                    }
                    setStream({ state: 'live', message: '' });
                    wait = 3000;
                    await readEventStream(res, onEvent);
                } catch (err) {
                    if (ac.signal.aborted) return;
                    if (err.fatal) {
                        setStream({ state: 'error', message: err.message });
                        return;
                    }
                    setStream({ state: 'error', message: `${err.message === 'Failed to fetch' ? 'Could not reach the server' : err.message} - trying again` });
                }
                if (ac.signal.aborted) return;
                await sleep(wait, ac.signal);
                wait = Math.min(30000, wait * 2);
            }
        })();
        return () => ac.abort();
    }, [applicationId, devEui]);

    const togglePause = () => {
        pausedRef.current = !pausedRef.current;
        setPaused(pausedRef.current);
        if (!pausedRef.current && heldRef.current.length) {
            const held = heldRef.current;
            heldRef.current = [];
            setHeldCount(0);
            setFrames((prev) => [...held, ...prev].slice(0, MAX_FRAMES));
        }
    };

    const clearFrames = () => {
        heldRef.current = [];
        setHeldCount(0);
        setFrames([]);
        setOpenId('');
    };

    // devices on the chosen gateway
    const gatewayDevices = useMemo(
        () => devices.filter(d => !gatewayId || d.gatewayId === gatewayId),
        [devices, gatewayId]
    );

    // applications that have a device on the chosen gateway (all applications when no gateway is chosen)
    const applicationOptions = useMemo(() => {
        if (!gatewayId) return applications;
        const used = new Set(gatewayDevices.map(d => String(d.applicationId || '').toLowerCase()));
        return applications.filter(a => used.has(String(a.id || '').toLowerCase()));
    }, [applications, gatewayDevices, gatewayId]);

    // devices of the chosen application (and gateway)
    const deviceOptions = useMemo(
        () => gatewayDevices.filter(d => !applicationId || sameId(d.applicationId, applicationId)),
        [gatewayDevices, applicationId]
    );

    const onGateway = (v) => { setGatewayId(v); setApplicationId(''); setDevEui(''); };
    const onApplication = (v) => { setApplicationId(v); setDevEui(''); };

    const selectedGateway = gateways.find(g => g._id === gatewayId);
    const selectedApplication = applications.find(a => sameId(a.id, applicationId));
    const selectedDevice = devices.find(d => sameId(d.devEui, devEui));

    const nameByEui = useMemo(() => {
        const m = {};
        devices.forEach(d => { m[String(d.devEui).toLowerCase()] = d.deviceName; });
        return m;
    }, [devices]);

    // newest first; filtered by direction and (when a gateway is chosen) by the gateway that heard / sent the frame
    const visibleFrames = useMemo(() => {
        const gwEui = selectedGateway ? String(selectedGateway.gatewayEui).toLowerCase() : '';
        return [...frames]
            .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
            .filter(f => direction === 'all' || f.direction === direction)
            .filter(f => !gwEui || f.gateways.some(g => g.id.toLowerCase() === gwEui));
    }, [frames, direction, selectedGateway]);

    // popup: the open frame and its neighbours in the list that is on screen (newest first)
    const openIndex = visibleFrames.findIndex(f => f.id === openId);
    const openFrame = openIndex >= 0 ? visibleFrames[openIndex] : null;
    const closeFrame = useCallback(() => setOpenId(''), []);
    const goNewer = useCallback(() => { if (openIndex > 0) setOpenId(visibleFrames[openIndex - 1].id); }, [openIndex, visibleFrames]);
    const goOlder = useCallback(() => { if (openIndex >= 0 && openIndex < visibleFrames.length - 1) setOpenId(visibleFrames[openIndex + 1].id); }, [openIndex, visibleFrames]);

    const problemList = Object.entries(problems).filter(([, m]) => m).map(([eui, m]) => `${nameByEui[eui] || eui}: ${m}`);

    const labelClass = 'block mb-1.5 font-bold text-[color:var(--c-text)] text-[14px]';
    const inputClass = 'w-full p-2.5 rounded-[4px] border border-[color:var(--c-border)] text-[14px] box-border bg-[color:var(--c-surface)]';
    const summaryRowClass = 'flex gap-2 text-[14px] text-[color:var(--c-text)] py-1 px-0 flex-wrap';
    const btnClass = 'py-[7px] px-3.5 rounded-[6px] border border-[color:var(--c-border-strong)] bg-[color:var(--c-surface)] text-[color:var(--c-text)] text-[13px] font-semibold cursor-pointer';

    const statusText = {
        idle: '',
        connecting: 'Connecting to ChirpStack...',
        live: paused ? `Paused${heldCount ? ` (${heldCount} new waiting)` : ''}` : 'Live',
        error: stream.message,
    }[stream.state];
    const statusColor = stream.state === 'error' ? 'var(--c-danger)' : stream.state === 'live' && !paused ? 'var(--c-success)' : 'var(--c-muted)';

    const downloadFrames = () => {
        const blob = new Blob([JSON.stringify(visibleFrames, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `lorawan-frames-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
        a.click();
        URL.revokeObjectURL(url);
    };

    return (
        <div className={pageClass(isCollapsed)}>
            <h2 className="mb-5">Analysis</h2>
            <div className="bg-[color:var(--c-surface)] p-[25px] max-[480px]:p-4 rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)]">
                <div className="grid [grid-template-columns:repeat(auto-fit,_minmax(min(240px,_100%),_1fr))] gap-5">
                    <div>
                        <label className={labelClass} htmlFor="analysis-gateway">Gateway</label>
                        <select id="analysis-gateway" className={inputClass} value={gatewayId} onChange={(e) => onGateway(e.target.value)} disabled={loading}>
                            <option value="">All gateways</option>
                            {gateways.map(g => (
                                <option key={g._id} value={g._id}>{g.gatewayName} - {g.gatewayEui}</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className={labelClass} htmlFor="analysis-application">Application</label>
                        <select id="analysis-application" className={inputClass} value={applicationId} onChange={(e) => onApplication(e.target.value)} disabled={loading}>
                            <option value="">All applications</option>
                            {applicationOptions.map(a => (
                                <option key={a.id} value={a.id}>{a.name}</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className={labelClass} htmlFor="analysis-device">Device</label>
                        <select id="analysis-device" className={inputClass} value={devEui} onChange={(e) => setDevEui(e.target.value)} disabled={loading}>
                            <option value="">All devices</option>
                            {deviceOptions.map(d => (
                                <option key={d.devEui} value={d.devEui}>{d.deviceName} - {d.devEui}</option>
                            ))}
                        </select>
                    </div>
                </div>

                <div className="mt-5.5 py-3.5 px-4 bg-[color:var(--c-surface-2)] border border-[color:var(--c-border)] rounded-[10px]">
                    <div className={summaryRowClass}><strong>Gateway:</strong> {selectedGateway ? `${selectedGateway.gatewayName} (${selectedGateway.gatewayEui})` : 'All gateways'}</div>
                    <div className={summaryRowClass}><strong>Application:</strong> {selectedApplication ? selectedApplication.name : 'All applications'}</div>
                    <div className={summaryRowClass}><strong>Device:</strong> {selectedDevice ? `${selectedDevice.deviceName} (${selectedDevice.devEui})` : `All devices (${deviceOptions.length})`}</div>
                </div>
            </div>

            <div className="bg-[color:var(--c-surface)] p-[25px] max-[480px]:p-4 rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)] mt-5">
                <div className="flex items-center gap-3 flex-wrap mb-3.5">
                    <h3 className="m-0 text-[17px]">LoRaWAN frames</h3>
                    {applicationId && (
                        <>
                            <span className="text-[13px] font-semibold" style={{ color: statusColor }}>
                                {stream.state === 'live' && !paused ? '● ' : ''}{statusText}
                            </span>
                            <span className="text-[13px] text-[color:var(--c-muted)]">
                                {visibleFrames.length} frame{visibleFrames.length === 1 ? '' : 's'}
                                {frames.length > visibleFrames.length ? ` shown, ${frames.length - visibleFrames.length} hidden by the filter` : ''}
                                {selectedDevice ? ` of ${selectedDevice.deviceName}` : selectedApplication ? ` of ${selectedApplication.name}` : ''}
                            </span>
                            <span className="flex-1" />
                            <select aria-label="Direction" className="rounded-[4px] border border-[color:var(--c-border)] text-[14px] box-border bg-[color:var(--c-surface)] w-auto py-[7px] px-2.5" value={direction} onChange={(e) => setDirection(e.target.value)}>
                                <option value="all">Uplink and downlink</option>
                                <option value="uplink">Uplink only</option>
                                <option value="downlink">Downlink only</option>
                            </select>
                            <button type="button" className={btnClass} onClick={togglePause}>{paused ? 'Resume' : 'Pause'}</button>
                            <button type="button" className={btnClass} onClick={clearFrames}>Clear</button>
                            <button type="button" className={btnClass} onClick={downloadFrames} disabled={visibleFrames.length === 0}>Download</button>
                        </>
                    )}
                </div>

                {!applicationId && (
                    <p className="text-[color:var(--c-muted)] text-[14px] m-0">Select an application to see the LoRaWAN frames of its devices, or also a device to see only that device.</p>
                )}

                {applicationId && notice && (
                    <p className="mt-0 mx-0 mb-3 py-2.5 px-3 rounded-[6px] bg-[color:color-mix(in_srgb,var(--c-warning)_14%,var(--c-surface))] text-[color:var(--c-warning)] text-[13px]">{notice}</p>
                )}
                {applicationId && problemList.length > 0 && (
                    <p className="mt-0 mx-0 mb-3 py-2.5 px-3 rounded-[6px] bg-[color:color-mix(in_srgb,var(--c-danger)_14%,var(--c-surface))] text-[color:var(--c-danger)] text-[13px]">
                        {problemList.slice(0, 3).join(' | ')}{problemList.length > 3 ? ` | and ${problemList.length - 3} more` : ''}
                    </p>
                )}

                {applicationId && visibleFrames.length === 0 && stream.state !== 'error' && (
                    <p className="text-[color:var(--c-muted)] text-[14px] m-0">
                        {stream.state === 'connecting'
                            ? 'Connecting...'
                            : frames.length > 0
                                ? `No frames match the current filter, but ${frames.length} other frame${frames.length === 1 ? ' was' : 's were'} received. Set the direction to "Uplink and downlink"${selectedGateway ? ' or the gateway to "All gateways"' : ''} to see ${frames.length === 1 ? 'it' : 'them'}.`
                                : 'No frames yet. ChirpStack keeps only the most recent frames of each device; new ones appear here as they happen.'}
                    </p>
                )}

                {applicationId && visibleFrames.length > 0 && (
                    <div className="max-h-[65dvh] overflow-auto border border-[color:var(--c-border)] rounded-[10px]">
                        <div className="flex items-center gap-4.5 py-2.5 px-4.5 max-[640px]:hidden sticky top-0 z-[1] bg-[color:var(--c-surface-2)] border-b border-b-[color:var(--c-border)] text-[12px] font-bold text-[color:var(--c-muted)] uppercase [letter-spacing:0.05em]">
                            <div className="w-[150px] [flex:0_0_auto]">Time</div>
                            <div className="[flex:0_0_auto] w-[210px]">Frame (click to open)</div>
                            <div className="flex-1">Details</div>
                            <div className="w-9.5 [flex:0_0_auto] text-center" title="Download one frame">Save</div>
                        </div>
                        {visibleFrames.map((f, i) => {
                            const name = f.deviceName || nameByEui[f.devEui] || '';
                            return (
                                <div key={f.id} className={`frame-row flex items-center gap-4.5 max-[640px]:flex-wrap max-[640px]:gap-x-3 max-[640px]:gap-y-2 py-3.5 px-4.5 max-[480px]:px-3 ${i === visibleFrames.length - 1 ? '[border-bottom:none]' : 'border-b border-b-[color:var(--c-border)]'}`}>
                                    <div className="w-[150px] max-[640px]:w-auto [flex:0_0_auto] text-[14px] text-[color:var(--c-text)] leading-[1.45]">{fmtTime(f.time)}</div>
                                    <div className="w-[210px] max-[640px]:w-auto max-[640px]:ml-auto [flex:0_0_auto]">
                                        <button
                                            type="button"
                                            className="frame-pill inline-flex items-center gap-2 py-1.5 px-3.5 border-none rounded-[18px] text-white text-[14px] font-medium cursor-pointer [box-shadow:0_1px_3px_rgba(0,0,0,0.15)]"
                                            onClick={() => setOpenId(f.id)}
                                            title="Open the frame data"
                                            style={{ backgroundColor: pillColor(f) }}
                                        >
                                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                                <circle cx="11" cy="11" r="8" />
                                                <path d="m21 21-4.3-4.3" />
                                                <path d="M11 8v6" />
                                                <path d="M8 11h6" />
                                            </svg>
                                            {f.type}
                                        </button>
                                    </div>
                                    <div className="[flex:1_1_0] max-[640px]:[flex:1_1_100%] max-[640px]:order-last min-w-0 flex flex-wrap gap-1.5">
                                        {chipsOf(f, name).map(([k, v]) => (
                                            <span key={k} className="py-0.5 px-2 rounded-[4px] border border-[color:var(--c-border)] bg-[color:var(--c-bg)] text-[color:var(--c-text)] text-[12px] [font-family:ui-monospace,_SFMono-Regular,_Menlo,_Consolas,_monospace] max-w-full [overflow-wrap:anywhere] sm:whitespace-nowrap">
                                                {k}: {v}
                                            </span>
                                        ))}
                                    </div>
                                    <button
                                        type="button"
                                        className="frame-dl w-9.5 h-9.5 [flex:0_0_auto] inline-flex items-center justify-center rounded-[8px] border border-[color:var(--c-border-strong)] bg-[color:var(--c-surface)] text-[color:var(--c-text)] cursor-pointer"
                                        onClick={() => downloadFrame(f, name)}
                                        title="Download this frame only"
                                        aria-label={`Download ${f.type} frame of ${fmtTime(f.time)}`}

                                    >
                                        <DownloadIcon />
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            <style>{`
                .frame-row:hover { background-color: #f0f7ff; }
                .frame-pill:hover { filter: brightness(1.08); transform: translateY(-1px); }
                .frame-pill { transition: filter .15s, transform .15s; }
                .frame-dl:hover { background-color: #1677ff !important; border-color: #1677ff !important; color: white !important; }
                .frame-dl, .frame-row { transition: background-color .15s, color .15s, border-color .15s; }
            `}</style>

            {openFrame && (
                <FrameModal
                    frame={openFrame}
                    name={openFrame.deviceName || nameByEui[openFrame.devEui] || ''}
                    index={openIndex}
                    total={visibleFrames.length}
                    onClose={closeFrame}
                    onPrev={goNewer}
                    onNext={goOlder}
                />
            )}
        </div>
    );
}
