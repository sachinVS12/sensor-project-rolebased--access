import { useEffect, useRef, useState } from 'react';
import { toast } from '../utils/toast';
import { pageClass } from '../utils/layout';
import { startPolling } from '../utils/polling';

// Dashboard page - opens first after every reload.
// Shows active / offline gateways, totals, charts and the gateway list. Data: GET /api/dashboard

const DASH_GREEN = '#27ae60';
const DASH_RED = '#e74c3c';
const DASH_BLUE = '#3498db';

function dashTimeAgo(iso) {
    if (!iso) return 'Never';
    const sec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    if (sec < 60) return `${sec}s ago`;
    if (sec < 3600) return `${Math.floor(sec / 60)} min ago`;
    if (sec < 86400) return `${Math.floor(sec / 3600)} h ago`;
    return `${Math.floor(sec / 86400)} d ago`;
}

// ---- Donut: active vs offline gateways ----
function DashDonut({ active, offline }) {
    const total = active + offline;
    const r = 70;
    const c = 2 * Math.PI * r;
    const activeLen = total ? (active / total) * c : 0;
    const offlineLen = total ? (offline / total) * c : 0;
    return (
        <div className="flex items-center justify-center gap-7 flex-wrap">
            <svg viewBox="0 0 200 200" className="w-[190px] max-w-full h-auto shrink-0" role="img" aria-label={`${active} active, ${offline} offline gateways`}>
                <g transform="rotate(-90 100 100)">
                    <circle cx="100" cy="100" r={r} fill="none" stroke="var(--c-border)" strokeWidth="26" />
                    {activeLen > 0 && (
                        <circle cx="100" cy="100" r={r} fill="none" stroke={DASH_GREEN} strokeWidth="26"
                            strokeDasharray={`${activeLen} ${c - activeLen}`} strokeDashoffset="0" />
                    )}
                    {offlineLen > 0 && (
                        <circle cx="100" cy="100" r={r} fill="none" stroke={DASH_RED} strokeWidth="26"
                            strokeDasharray={`${offlineLen} ${c - offlineLen}`} strokeDashoffset={-activeLen} />
                    )}
                </g>
                <text x="100" y="98" textAnchor="middle" fontSize="32" fontWeight="bold" fill="var(--c-text)">{total}</text>
                <text x="100" y="120" textAnchor="middle" fontSize="13" fill="var(--c-muted)">gateways</text>
            </svg>
            <div className="text-[14px] text-[color:var(--c-text)]">
                <div className="mb-2.5">
                    <span className="inline-block w-3 h-3 rounded-[3px] bg-[#27ae60] mr-2" />
                    Active: <strong>{active}</strong>
                </div>
                <div>
                    <span className="inline-block w-3 h-3 rounded-[3px] bg-[#e74c3c] mr-2" />
                    Offline: <strong>{offline}</strong>
                </div>
            </div>
        </div>
    );
}

// ---- Line / area chart: uplinks per hour (last 24 h) ----
function DashAreaChart({ points }) {
    const width = 600, height = 250, left = 42, right = 14, top = 14, bottom = 34;
    const cw = width - left - right, ch = height - top - bottom;
    const maxCount = Math.max(1, ...points.map(p => p.count));
    const xAt = (i) => left + (points.length > 1 ? i / (points.length - 1) : 0.5) * cw;
    const yAt = (v) => top + ch - (v / maxCount) * ch;
    const line = points.map((p, i) => `${xAt(i)},${yAt(p.count)}`).join(' ');
    const area = `${left},${top + ch} ${line} ${left + cw},${top + ch}`;
    const ticks = [...new Set([0, 0.25, 0.5, 0.75, 1].map(f => Math.round(f * maxCount)))];
    const hourLabel = (iso) => `${String(new Date(iso).getHours()).padStart(2, '0')}:00`;
    return (
        <svg width="100%" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Uplinks per hour">
            {ticks.map(t => (
                <g key={t}>
                    <line x1={left} x2={left + cw} y1={yAt(t)} y2={yAt(t)} stroke="var(--c-border)" />
                    <text x={left - 6} y={yAt(t) + 4} textAnchor="end" fontSize="11" fill="var(--c-muted)">{t}</text>
                </g>
            ))}
            <polygon points={area} fill="rgba(52,152,219,0.15)" />
            <polyline points={line} fill="none" stroke={DASH_BLUE} strokeWidth="2.5" strokeLinejoin="round" />
            {points.map((p, i) => (
                <circle key={p.hour} cx={xAt(i)} cy={yAt(p.count)} r="3.5" fill={DASH_BLUE}>
                    <title>{`${hourLabel(p.hour)} - ${p.count} uplink(s)`}</title>
                </circle>
            ))}
            {points.map((p, i) => (i % 4 === 0 || i === points.length - 1) && (
                <text key={`x${p.hour}`} x={xAt(i)} y={height - 12} textAnchor="middle" fontSize="11" fill="var(--c-muted)">{hourLabel(p.hour)}</text>
            ))}
        </svg>
    );
}

// ---- Bar chart (vertical) ----
function DashBarChart({ items, emptyText }) {
    if (!items.length) {
        return <div className="py-15 px-0 text-center text-[color:var(--c-muted)] text-[14px]">{emptyText}</div>;
    }
    const width = 600, height = 250, left = 42, right = 14, top = 22, bottom = 40;
    const cw = width - left - right, ch = height - top - bottom;
    const maxVal = Math.max(1, ...items.map(i => i.value));
    const slot = cw / items.length;
    const barW = Math.min(64, slot * 0.6);
    const yAt = (v) => top + ch - (v / maxVal) * ch;
    const ticks = [...new Set([0, 0.5, 1].map(f => Math.round(f * maxVal)))];
    const short = (t) => (t.length > 12 ? t.slice(0, 11) + '…' : t);
    return (
        <svg width="100%" viewBox={`0 0 ${width} ${height}`} role="img">
            {ticks.map(t => (
                <g key={t}>
                    <line x1={left} x2={left + cw} y1={yAt(t)} y2={yAt(t)} stroke="var(--c-border)" />
                    <text x={left - 6} y={yAt(t) + 4} textAnchor="end" fontSize="11" fill="var(--c-muted)">{t}</text>
                </g>
            ))}
            {items.map((it, i) => {
                const cx = left + slot * i + slot / 2;
                return (
                    <g key={it.label + i}>
                        <rect x={cx - barW / 2} y={yAt(it.value)} width={barW} height={top + ch - yAt(it.value)} rx="3" fill={it.color || DASH_BLUE}>
                            <title>{`${it.label}: ${it.value}`}</title>
                        </rect>
                        <text x={cx} y={yAt(it.value) - 6} textAnchor="middle" fontSize="12" fontWeight="bold" fill="var(--c-text)">{it.value}</text>
                        <text x={cx} y={height - 16} textAnchor="middle" fontSize="12" fill="var(--c-text-2)">{short(it.label)}</text>
                    </g>
                );
            })}
        </svg>
    );
}

// the last dashboard answer is kept for the browser tab (it survives a refresh), so a reload paints the numbers at once
// and the fresh ones replace them a moment later
const DASH_CACHE_KEY = 'sensors.dashboard';
function readDashCache() {
    try { return JSON.parse(sessionStorage.getItem(DASH_CACHE_KEY)) || null; } catch { return null; }
}
function writeDashCache(value) {
    try { sessionStorage.setItem(DASH_CACHE_KEY, JSON.stringify(value)); } catch { /* storage full or blocked: only the instant paint is lost */ }
}

export default function DashboardPage({ isCollapsed }) {
    const [data, setData] = useState(readDashCache);
    const failing = useRef(false);   // true while loads keep failing, so the toast shows once per outage, not every 10 s

    const load = async () => {
        try {
            const res = await fetch('/api/dashboard');
            if (!res.ok) throw new Error('Failed to load dashboard');
            const fresh = await res.json();
            setData(fresh);
            writeDashCache(fresh);
            failing.current = false;
        } catch (err) {
            if (!failing.current) {
                failing.current = true;
                toast.error(`${err.message === 'Failed to fetch' ? 'Could not reach the server' : err.message}. Retrying every 10 seconds.`);
            }
        }
    };

    // load now, then refresh every 10 s while this page is open
    useEffect(() => {
        load();
        const stopPolling = startPolling(load, 10000);
        window.addEventListener('downlink-update', load);
        return () => {
            stopPolling();
            window.removeEventListener('downlink-update', load);
        };
    }, []);

    const pageCls = pageClass(isCollapsed);
    const cardClass = 'bg-[color:var(--c-surface)] p-5.5 max-[480px]:p-4 min-w-0 rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)]';
    const thClass = 'p-3 text-left bg-[color:var(--c-header)] text-[color:var(--c-on-header)] text-[14px]';
    const tdClass = 'p-3 border-b border-b-[color:var(--c-border)] text-[14px]';

    const statCard = (label, value, color) => (
        <div className={cardClass} style={{ borderTop: `4px solid ${color}` }}>
            <div className="text-[13px] text-[color:var(--c-text-2)] mb-2">{label}</div>
            <div className="text-[34px] max-[480px]:text-[28px] font-bold text-[color:var(--c-text)]">{value}</div>
        </div>
    );

    const badge = (status) => (
        <span className={`py-[3px] px-2.5 rounded-[12px] text-[12px] font-bold ${status === 'active' ? 'bg-[color:color-mix(in_srgb,var(--c-success)_14%,var(--c-surface))]' : 'bg-[color:color-mix(in_srgb,var(--c-danger)_14%,var(--c-surface))]'} ${status === 'active' ? 'text-[color:var(--c-success)]' : 'text-[color:var(--c-danger)]'}`}>{status === 'active' ? 'Active' : 'Offline'}</span>
    );

    if (!data) {
        return (
            <div className={pageCls}>
                <h2 className="mb-5">Dashboard</h2>
            </div>
        );
    }

    const t = data.totals;
    const d = data.downlinkByStatus;

    return (
        <div className={pageCls}>
            <h2 className="mb-1.5">Dashboard</h2>
            <p className="text-[12px] text-[color:var(--c-muted)] mb-5">
                Updated {new Date(data.generatedAt).toLocaleTimeString()} - refreshes every 10 seconds. A gateway counts as active
                if it forwarded an uplink in the last {data.activeMinutes} minutes.
            </p>

            <div className="grid [grid-template-columns:repeat(auto-fit,_minmax(min(170px,_100%),_1fr))] gap-4 mb-5">
                {statCard('Active gateways', t.active, DASH_GREEN)}
                {statCard('Offline gateways', t.offline, DASH_RED)}
                {statCard('Total gateways', t.gateways, '#7f8c8d')}
                {statCard('Devices', t.devices, '#9b59b6')}
                {statCard('Uplinks (24 h)', t.uplinks24h, DASH_BLUE)}
            </div>

            <div className="grid [grid-template-columns:repeat(auto-fit,_minmax(min(380px,_100%),_1fr))] gap-4 mb-5">
                <div className={cardClass}>
                    <h3 className="mb-3.5 text-[16px]">Gateway status</h3>
                    <DashDonut active={t.active} offline={t.offline} />
                </div>
                <div className={cardClass}>
                    <h3 className="mb-3.5 text-[16px]">Uplinks per hour (last 24 h)</h3>
                    <DashAreaChart points={data.uplinksPerHour} />
                </div>
                <div className={cardClass}>
                    <h3 className="mb-3.5 text-[16px]">Uplinks per gateway (last 24 h)</h3>
                    <DashBarChart items={data.uplinksPerGateway} emptyText="No gateways yet" />
                </div>
                <div className={cardClass}>
                    <h3 className="mb-3.5 text-[16px]">Downlinks by status</h3>
                    <DashBarChart
                        items={[
                            { label: 'Queued', value: d.queued, color: '#e65100' },
                            { label: 'Transmitted', value: d.transmitted, color: '#1565c0' },
                            { label: 'Acknowledged', value: d.acknowledged, color: DASH_GREEN },
                            { label: 'Failed', value: d.failed, color: DASH_RED }
                        ]}
                    />
                </div>
            </div>

            <div className={cardClass}>
                <h3 className="mb-3.5 text-[16px]">Gateways</h3>
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] border-collapse">
                        <thead>
                            <tr>
                                <th className={thClass}>Name</th>
                                <th className={thClass}>Gateway EUI</th>
                                <th className={thClass}>Mode</th>
                                <th className={thClass}>Last uplink</th>
                                <th className={thClass}>Uplinks (24 h)</th>
                                <th className={thClass}>Status</th>
                            </tr>
                        </thead>
                        <tbody>
                            {data.gateways.length === 0 ? (
                                <tr><td colSpan="6" className={`${tdClass} text-center text-[color:var(--c-muted)]`}>No gateways yet - add one in the Gateway page</td></tr>
                            ) : data.gateways.map((g, i) => (
                                <tr key={g.id} className={`${i % 2 === 0 ? 'bg-[color:var(--c-surface)]' : 'bg-[color:var(--c-surface-2)]'}`}>
                                    <td className={tdClass}>{g.name}</td>
                                    <td className={`${tdClass} [font-family:monospace]`}>{g.eui}</td>
                                    <td className={tdClass}>{g.mode}</td>
                                    <td className={tdClass} title={g.lastSeen ? new Date(g.lastSeen).toLocaleString() : ''}>{dashTimeAgo(g.lastSeen)}</td>
                                    <td className={tdClass}>{g.uplinks24h}</td>
                                    <td className={tdClass}>{badge(g.status)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
}
