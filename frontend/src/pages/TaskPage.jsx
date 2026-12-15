import { useEffect, useMemo, useRef, useState } from 'react';
import Modal from '../components/common/Modal';
import { confirmDialog } from '../utils/confirm';
import { chirpstackNote } from '../utils/chirpstack';
import { toast } from '../utils/toast';
import { euiParam, asList } from '../utils/ids';
import { pageClass } from '../utils/layout';
import { startPolling } from '../utils/polling';

// Task page - the downlink queue: everything sent from the Downlink page and its status
export default function TaskPage({ devices = [], isCollapsed }) {
    const [queue, setQueue] = useState([]);
    const [queueDevice, setQueueDevice] = useState('all');
    const [queueError, setQueueError] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');   // all | queued | transmitted | acknowledged | failed
    const lastEventAt = useRef(0);   // when the last live (WebSocket) update arrived
    const [popupKey, setPopupKey] = useState(null);   // key of the row (message) whose data popup is open

    // One row per sent message: chunks that share a messageId are merged (older entries without one stay single rows)
    const groups = useMemo(() => {
        const map = new Map();
        queue.forEach(q => {
            const key = q.messageId || q._id;
            if (!map.has(key)) map.set(key, { key, chunks: [] });
            map.get(key).chunks.push(q);
        });
        return [...map.values()].map(g => {
            g.chunks.sort((a, b) => (a.chunkIndex || 1) - (b.chunkIndex || 1));
            return { ...g, first: g.chunks[0] };
        });
    }, [queue]);

    const popupGroup = groups.find(g => g.key === popupKey) || null;

    const loadQueue = async () => {
        try {
            const startedAt = Date.now();
            const url = queueDevice === 'all' ? '/api/downlinks' : `/api/downlinks?devEui=${euiParam(queueDevice)}`;
            const res = await fetch(url);
            if (!res.ok) throw new Error('Failed to load queue');
            const rows = await res.json();
            if (startedAt < lastEventAt.current) return;   // a newer live update already arrived; the next refresh will catch up
            setQueue(asList(rows));
            setQueueError('');
        } catch (err) {
            setQueueError(err.message);
        }
    };

    // fallback refresh every 3 s while this page is open (live updates arrive instantly through the event above)
    useEffect(() => {
        loadQueue();
        const stopPolling = startPolling(loadQueue, 3000);
        return () => stopPolling();
    }, [queueDevice]);

    // Live updates over the WebSocket: the server pushes the changed record (queued / transmitted / acknowledged /
    // failed / removed) and it is applied here directly, with no reload, so times appear the moment they happen
    useEffect(() => {
        const newestFirst = (a, b) =>
            (new Date(b.createdAt) - new Date(a.createdAt)) || ((a.chunkIndex || 1) - (b.chunkIndex || 1));

        const onUpdate = (e) => {
            const detail = e.detail || {};
            const d = detail.downlink;
            if (!d) { loadQueue(); return; }   // reconnected: reload once to catch up
            if (queueDevice !== 'all' && String(d.devEui).toLowerCase() !== String(queueDevice).toLowerCase()) return;

            lastEventAt.current = Date.now();
            setQueue(prev => {
                if (detail.event === 'deleted') return prev.filter(q => q._id !== d._id);
                const i = prev.findIndex(q => q._id === d._id);
                if (i >= 0) {
                    const next = prev.slice();
                    next[i] = d;
                    return next;
                }
                return [d, ...prev].sort(newestFirst);
            });
        };

        window.addEventListener('downlink-update', onUpdate);
        return () => window.removeEventListener('downlink-update', onUpdate);
    }, [queueDevice]);

    const handleDelete = async (group) => {
        const many = group.chunks.length > 1;
        const queued = group.chunks.some(c => c.status === 'queued');
        const ok = await confirmDialog({
            title: 'Delete this entry?',
            message: `It will be deleted from the list${many ? ` (all ${group.chunks.length} chunks)` : ''}.` + (queued ? '\nChunks that are still queued are taken out of the ChirpStack device queue too, so they are not sent.' : ''),
            confirmText: 'Delete'
        });
        if (!ok) return;
        try {
            // one request for the whole message (the server keeps ChirpStack's queue in step); old entries without a message id one by one
            const msgId = group.chunks[0] && group.chunks[0].messageId;
            const urls = msgId && group.chunks.every(c => c.messageId === msgId)
                ? [`/api/downlinks/message/${encodeURIComponent(msgId)}`]
                : group.chunks.map(c => `/api/downlinks/${encodeURIComponent(c._id)}`);
            let note = '';
            for (const url of urls) {
                const res = await fetch(url, { method: 'DELETE' });
                const data = await res.json().catch(() => ({}));
                if (!res.ok && res.status !== 404) throw new Error(data.error || 'Failed to delete the entry');
                note += chirpstackNote(data.chirpstack);
            }
            toast.success('Deleted successfully' + note);
        } catch (err) {
            toast.error(err.message || 'Failed to delete the entry');
        }
        loadQueue();
    };

    const thClass = 'p-3 text-left bg-[color:var(--c-header)] text-[color:var(--c-on-header)] text-[14px]';
    const tdClass = 'p-3 border-b border-b-[color:var(--c-border)] text-[14px]';

    const EyeIcon = () => (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
            <circle cx="12" cy="12" r="3" />
        </svg>
    );

    const dataText = (q) => q.dataHex || q.data || '';
    const byteLen = (q) => (q.dataHex ? q.dataHex.length / 2 : (q.data ? atob(q.data).length : 0));

    // Status of a whole message = its least advanced chunk (any failed chunk makes it failed)
    const STATUS_RANK = { queued: 0, transmitted: 1, acknowledged: 2 };
    const groupStatus = (group) => {
        if (group.chunks.some(c => c.status === 'failed')) return 'failed';
        return group.chunks.reduce((min, c) => ((STATUS_RANK[c.status] ?? 0) < (STATUS_RANK[min] ?? 0) ? c.status : min), group.chunks[0].status);
    };
    const groupBytes = (group) => group.chunks.reduce((sum, c) => sum + byteLen(c), 0);

    // Time of a whole message for one step (transmittedAt / acknowledgedAt) = when its last chunk reached that step;
    // empty until every chunk has reached it
    const groupTime = (group, field) => {
        if (!group.chunks.every(c => c[field])) return null;
        return Math.max(...group.chunks.map(c => new Date(c[field]).getTime()));
    };
    // shown with milliseconds, because Transmitted and Acknowledged can be less than a second apart
    const fmtTime = (v) => new Date(v).toLocaleString(undefined, {
        year: 'numeric', month: 'numeric', day: 'numeric',
        hour: 'numeric', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3
    });
    // what to show when a step has no time yet: "-" if it will never happen, otherwise "Pending"
    const noTimeText = (failed, field, confirmed) =>
        (failed || (field === 'acknowledgedAt' && !confirmed)) ? '-' : 'Pending';
    const timeCell = (group, field) => {
        const t = groupTime(group, field);
        return t ? fmtTime(t) : <span className="text-[color:var(--c-muted)]">{noTimeText(group.chunks.some(c => c.status === 'failed'), field, group.first.confirmed)}</span>;
    };
    const chunkTimeText = (c, field) => (c[field] ? fmtTime(c[field]) : noTimeText(c.status === 'failed', field, c.confirmed));

    // rows shown in the table (filtered by the Status dropdown)
    const visibleGroups = statusFilter === 'all' ? groups : groups.filter(g => groupStatus(g) === statusFilter);

    const statusBadge = (status) => {
        const map = {
            queued: { bg: 'color-mix(in srgb, var(--c-warning) 14%, var(--c-surface))', fg: 'var(--c-warning)', label: 'Queued' },
            transmitted: { bg: 'color-mix(in srgb, var(--c-accent2) 14%, var(--c-surface))', fg: 'var(--c-accent)', label: 'Transmitted' },
            acknowledged: { bg: 'color-mix(in srgb, var(--c-success) 14%, var(--c-surface))', fg: 'var(--c-success)', label: 'Acknowledged' },
            failed: { bg: 'color-mix(in srgb, var(--c-danger) 14%, var(--c-surface))', fg: 'var(--c-danger)', label: 'Failed' }
        };
        const m = map[status] || { bg: '#eee', fg: '#333', label: status };
        return <span className="py-[3px] px-2.5 rounded-[12px] text-[12px] font-bold" style={{ backgroundColor: m.bg, color: m.fg }}>{m.label}</span>;
    };

    return (
        <div className={pageClass(isCollapsed)}>
            <h2 className="mb-5">Task</h2>
                <div className="bg-[color:var(--c-surface)] p-[25px] max-[480px]:p-4 rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)]">
                    <div className="flex items-center gap-3 mb-4 flex-wrap">
                        <label className="font-bold text-[color:var(--c-text)]">Device</label>
                        <select className="p-2.5 rounded-[4px] border border-[color:var(--c-border)] text-[14px] box-border w-auto min-w-[min(240px,100%)] max-w-full" value={queueDevice} onChange={(e) => setQueueDevice(e.target.value)}>
                            <option value="all">All devices</option>
                            {devices.map(d => (
                                <option key={d.devEui} value={(d.devEui || '').toLowerCase()}>{d.deviceName}</option>
                            ))}
                        </select>
                        <button onClick={loadQueue} className="py-2 px-4 border border-[color:var(--c-accent2)] text-[color:var(--c-accent2)] bg-[color:var(--c-surface)] rounded-[6px] cursor-pointer">
                            Refresh
                        </button>
                        <span className="text-[12px] text-[color:var(--c-muted)]">Updates every 3 seconds</span>

                        <label className="font-bold text-[color:var(--c-text)] ml-3 max-[560px]:ml-0">Status</label>
                        <select className="p-2.5 rounded-[4px] border border-[color:var(--c-border)] text-[14px] box-border w-auto min-w-[min(170px,100%)] max-w-full" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                            <option value="all">All statuses</option>
                            <option value="queued">Queued</option>
                            <option value="transmitted">Transmitted</option>
                            <option value="acknowledged">Acknowledged</option>
                            <option value="failed">Failed</option>
                        </select>
                    </div>

                    {queueError && <p className="text-[color:var(--c-danger)]">{queueError}</p>}

                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[900px] border-collapse">
                            <thead>
                                <tr>
                                    <th className={thClass}>Queued Time</th>
                                    <th className={thClass}>Transmitted Time</th>
                                    <th className={thClass}>Acknowledged Time</th>
                                    <th className={thClass}>Device</th>
                                    <th className={thClass}>FPort</th>
                                    <th className={thClass}>Confirmed</th>
                                    <th className={thClass}>Data (hex)</th>
                                    <th className={thClass}>Status</th>
                                    <th className="p-3 bg-[color:var(--c-header)] text-[color:var(--c-on-header)] text-[14px] text-center">Delete</th>
                                </tr>
                            </thead>
                            <tbody>
                                {visibleGroups.length === 0 ? (
                                    <tr><td colSpan="9" className={`${tdClass} text-center text-[color:var(--c-muted)]`}>
                                        {groups.length === 0 ? 'Queue is empty' : 'No entries with this status'}
                                    </td></tr>
                                ) : visibleGroups.map((g, i) => {
                                    const q = g.first;
                                    const sent = g.chunks.filter(c => (STATUS_RANK[c.status] ?? 0) >= 1).length;
                                    const mixed = g.chunks.length > 1 && new Set(g.chunks.map(c => c.status)).size > 1;
                                    return (
                                        <tr key={g.key} className={`${i % 2 === 0 ? 'bg-[color:var(--c-surface)]' : 'bg-[color:var(--c-surface-2)]'}`}>
                                            <td className={tdClass}>{fmtTime(q.createdAt)}</td>
                                            <td className={tdClass}>{timeCell(g, 'transmittedAt')}</td>
                                            <td className={tdClass}>{timeCell(g, 'acknowledgedAt')}</td>
                                            <td className={tdClass}>{q.deviceName || q.devEui}</td>
                                            <td className={tdClass}>{q.fPort}</td>
                                            <td className={tdClass}>{q.confirmed ? 'Yes' : 'No'}</td>
                                            <td className={tdClass}>
                                                <button
                                                    onClick={() => setPopupKey(g.key)}
                                                    title="View data"
                                                    aria-label="View data"
                                                    className="[background:none] border-none cursor-pointer text-[color:var(--c-accent2)] p-0 align-middle"
                                                >
                                                    <EyeIcon />
                                                </button>
                                                <span className="ml-2 text-[12px] text-[color:var(--c-muted)]">
                                                    {groupBytes(g)} bytes{g.chunks.length > 1 ? ` - ${g.chunks.length} chunks` : ''}
                                                </span>
                                            </td>
                                            <td className={tdClass}>
                                                {statusBadge(groupStatus(g))}
                                                {mixed && <div className="text-[11px] text-[color:var(--c-muted)] mt-1">{sent} of {g.chunks.length} sent</div>}
                                            </td>
                                            <td className={`${tdClass} text-center`}>
                                                <button
                                                    onClick={() => handleDelete(g)}
                                                    title="Delete"
                                                    aria-label="Delete"
                                                    className="[background:none] border-none cursor-pointer text-[#e74c3c] p-1 inline-flex"
                                                >
                                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                                        <path d="M3 6h18" />
                                                        <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
                                                        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                                                        <path d="M10 11v6" />
                                                        <path d="M14 11v6" />
                                                    </svg>
                                                </button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>

            {popupGroup && (
                <Modal title="Downlink data" onClose={() => setPopupKey(null)}>
                    <p className="mt-0 mx-0 mb-4 py-2.5 px-3.5 text-[14px] text-[color:var(--c-text)] bg-[color:var(--c-surface-2)] rounded-[10px]">
                        {popupGroup.first.deviceName || popupGroup.first.devEui} &middot; FPort {popupGroup.first.fPort} &middot; {groupBytes(popupGroup)} bytes
                        {popupGroup.chunks.length > 1 && <> &middot; {popupGroup.chunks.length} chunks</>}
                    </p>
                    {popupGroup.chunks.map((c, i) => (
                        <div key={c._id} className={`${i === popupGroup.chunks.length - 1 ? 'mb-0' : 'mb-4'}`}>
                            <div className="flex justify-between items-center mb-1.5">
                                <span className="text-[13px] font-bold text-[color:var(--c-text)]">
                                    {popupGroup.chunks.length > 1 ? `Chunk ${c.chunkIndex || i + 1} - ` : ''}{byteLen(c)} bytes
                                </span>
                                {statusBadge(c.status)}
                            </div>
                            <div className="[font-family:monospace] text-[14px] break-all bg-[color:var(--c-surface-2)] border border-[color:var(--c-border)] rounded-[10px] p-3">
                                {dataText(c)}
                            </div>
                            <div className="mt-1.5 mx-0 mb-0 text-[12px] text-[color:var(--c-muted)] leading-[1.6]">
                                <div>Queued: {fmtTime(c.createdAt)}</div>
                                <div>Transmitted: {chunkTimeText(c, 'transmittedAt')}</div>
                                <div>Acknowledged: {chunkTimeText(c, 'acknowledgedAt')}</div>
                            </div>
                            {c.status === 'failed' && c.error && (
                                <p className="mt-1.5 mx-0 mb-0 text-[12px] text-[color:var(--c-danger)]">{c.error}</p>
                            )}
                        </div>
                    ))}
                </Modal>
            )}
        </div>
    );
}
