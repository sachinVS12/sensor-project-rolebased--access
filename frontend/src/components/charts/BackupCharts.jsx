import { dayLabel, formatBytes, formatCount } from '../../utils/backup';

// Small SVG charts of Settings > Database Backup. Colours come from the theme variables (text, lines) or are fixed
// palette colours; no inline style is needed, because SVG attributes carry the run-time values.
export const CHART_COLORS = { gateways: '#3498db', devices: '#9b59b6', admin: '#e67e22', receivedData: '#27ae60' };

const EMPTY = 'py-12 px-0 text-center text-[color:var(--c-muted)] text-[14px]';

// ---- Area chart: one value per day ----
export function DayAreaChart({ points, color = '#27ae60', unit = 'record' }) {
    if (!points.length || points.every((p) => p.count === 0)) return <div className={EMPTY}>No received data in this period</div>;
    const width = 600, height = 250, left = 46, right = 14, top = 14, bottom = 34;
    const cw = width - left - right, ch = height - top - bottom;
    const max = Math.max(1, ...points.map((p) => p.count));
    const xAt = (i) => left + (points.length > 1 ? i / (points.length - 1) : 0.5) * cw;
    const yAt = (v) => top + ch - (v / max) * ch;
    const line = points.map((p, i) => `${xAt(i)},${yAt(p.count)}`).join(' ');
    const area = `${left},${top + ch} ${line} ${left + cw},${top + ch}`;
    const ticks = [...new Set([0, 0.5, 1].map((f) => Math.round(f * max)))];
    return (
        <svg width="100%" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Received data per day">
            {ticks.map((t) => (
                <g key={t}>
                    <line x1={left} x2={left + cw} y1={yAt(t)} y2={yAt(t)} stroke="var(--c-border)" />
                    <text x={left - 6} y={yAt(t) + 4} textAnchor="end" fontSize="11" fill="var(--c-muted)">{formatCount(t)}</text>
                </g>
            ))}
            <polygon points={area} fill={color} fillOpacity="0.15" />
            <polyline points={line} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />
            {points.map((p, i) => (
                <circle key={p.day} cx={xAt(i)} cy={yAt(p.count)} r="3.5" fill={color}>
                    <title>{`${dayLabel(p.day)} - ${formatCount(p.count)} ${unit}${p.count === 1 ? '' : 's'}`}</title>
                </circle>
            ))}
            {points.map((p, i) => (i % 2 === 0 || i === points.length - 1) && (
                <text key={`x${p.day}`} x={xAt(i)} y={height - 12} textAnchor="middle" fontSize="11" fill="var(--c-muted)">{dayLabel(p.day)}</text>
            ))}
        </svg>
    );
}

// ---- Horizontal bars: a name and its value (long gateway / device names stay readable) ----
export function HBarChart({ items, color = '#3498db', emptyText = 'Nothing to show yet' }) {
    if (!items.length) return <div className={EMPTY}>{emptyText}</div>;
    const width = 600, labelW = 170, valueW = 60, rowH = 32, top = 4;
    const barMax = width - labelW - valueW;
    const max = Math.max(1, ...items.map((i) => i.value));
    const short = (t) => (t.length > 22 ? `${t.slice(0, 21)}…` : t);
    return (
        <svg width="100%" viewBox={`0 0 ${width} ${top * 2 + items.length * rowH}`} role="img">
            {items.map((it, i) => {
                const y = top + i * rowH;
                const w = Math.max(2, (it.value / max) * barMax);
                return (
                    <g key={it.label + i}>
                        <text x={labelW - 10} y={y + rowH / 2 + 4} textAnchor="end" fontSize="12" fill="var(--c-text-2)">{short(it.label)}</text>
                        <rect x={labelW} y={y + 6} width={w} height={rowH - 12} rx="3" fill={color}>
                            <title>{`${it.label}: ${formatCount(it.value)}`}</title>
                        </rect>
                        <text x={labelW + w + 8} y={y + rowH / 2 + 4} fontSize="12" fontWeight="bold" fill="var(--c-text)">{formatCount(it.value)}</text>
                    </g>
                );
            })}
        </svg>
    );
}

// ---- Donut: the share of every item in the data size ----
export function ShareDonut({ slices, centerLabel }) {
    const total = slices.reduce((a, s) => a + s.value, 0);
    if (total <= 0) return <div className={EMPTY}>No data stored yet</div>;
    const r = 70, c = 2 * Math.PI * r;
    let offset = 0;
    return (
        <div className="flex items-center justify-center gap-7 flex-wrap">
            <svg viewBox="0 0 200 200" className="w-[190px] max-w-full h-auto shrink-0" role="img" aria-label="Data size by item">
                <g transform="rotate(-90 100 100)">
                    <circle cx="100" cy="100" r={r} fill="none" stroke="var(--c-border)" strokeWidth="26" />
                    {slices.filter((s) => s.value > 0).map((s) => {
                        const len = (s.value / total) * c;
                        const el = <circle key={s.label} cx="100" cy="100" r={r} fill="none" stroke={s.color} strokeWidth="26" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} />;
                        offset += len;
                        return el;
                    })}
                </g>
                <text x="100" y="98" textAnchor="middle" fontSize="22" fontWeight="bold" fill="var(--c-text)">{formatBytes(total)}</text>
                <text x="100" y="120" textAnchor="middle" fontSize="13" fill="var(--c-muted)">{centerLabel}</text>
            </svg>
            <ul className="m-0 p-0 list-none text-[14px] text-[color:var(--c-text)]">
                {slices.map((s) => (
                    <li key={s.label} className="flex items-center gap-2 mb-2 last:mb-0">
                        <svg width="12" height="12" aria-hidden="true"><rect width="12" height="12" rx="3" fill={s.color} /></svg>
                        <span>{s.label}: <strong>{formatBytes(s.value)}</strong></span>
                    </li>
                ))}
            </ul>
        </div>
    );
}
