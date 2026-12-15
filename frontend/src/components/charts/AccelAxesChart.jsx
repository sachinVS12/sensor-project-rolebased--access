import { useMemo, useState } from 'react';

// X, Y and Z charts of one accelerometer dataset (decodedPayload.accelerometer, in mg): one panel per axis with its rmsPeak,
// min / max and a hover read-out. `entry` is a payload history entry that has `accelerometer`.
const AXES = [
    { key: 'x', name: 'X axis', color: '#ff6b6b' },
    { key: 'y', name: 'Y axis', color: '#2e9e5b' },
    { key: 'z', name: 'Z axis', color: '#4a90e2' },
];
const W = 1000;
const H = 240;
const PAD = { left: 64, right: 20, top: 16, bottom: 32 };

function AxisPanel({ name, color, axis }) {
    const [hover, setHover] = useState(null);   // sample number inside the axis

    const geo = useMemo(() => {
        const mg = axis.mg;
        const n = mg.length;
        let min = Infinity;
        let max = -Infinity;
        for (const v of mg) { if (v < min) min = v; if (v > max) max = v; }
        const pad = (max - min) * 0.1 || 10;
        const lo = min - pad;
        const hi = max + pad;
        const cw = W - PAD.left - PAD.right;
        const ch = H - PAD.top - PAD.bottom;
        const x = (i) => PAD.left + (i / (n - 1 || 1)) * cw;
        const y = (v) => PAD.top + ((hi - v) / (hi - lo)) * ch;
        const points = mg.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
        return { mg, n, min, max, lo, hi, cw, ch, x, y, points };
    }, [axis]);

    const ticks = [0, 0.25, 0.5, 0.75, 1];
    const onMove = (e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const px = ((e.clientX - rect.left) / rect.width) * W;
        const i = Math.round(((px - PAD.left) / geo.cw) * (geo.n - 1));
        setHover(i >= 0 && i < geo.n ? i : null);
    };
    const showZero = geo.lo < 0 && geo.hi > 0;

    return (
        <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 mb-1.5 text-[13px] text-[color:var(--c-text-2)]">
                <strong className="text-[15px]" style={{ color }}>{name}</strong>
                <span>rmsPeak: <strong className="text-[color:var(--c-text)]">{axis.rmsPeak} mg</strong></span>
                <span>Min: {geo.min} mg</span>
                <span>Max: {geo.max} mg</span>
                <span>{geo.n} samples</span>
                {hover !== null && <span className="font-bold text-[color:var(--c-text)]">Sample {hover}: {geo.mg[hover]} mg</span>}
            </div>
            <div className="border-2 border-[color:var(--c-border)] rounded-[8px] p-2.5 max-[480px]:p-1">
                <svg
                    width="100%"
                    viewBox={`0 0 ${W} ${H}`}
                    className="block w-full h-auto"
                    role="img"
                    aria-label={`${name} acceleration in mg, ${geo.n} samples`}
                    onMouseMove={onMove}
                    onMouseLeave={() => setHover(null)}
                >
                    {ticks.map((p) => {
                        const gy = PAD.top + p * geo.ch;
                        return (
                            <g key={p}>
                                <line x1={PAD.left} y1={gy} x2={W - PAD.right} y2={gy} stroke="var(--c-border)" strokeWidth="1" />
                                <text x={PAD.left - 8} y={gy + 4} textAnchor="end" fontSize="11" fill="var(--c-text-2)">{Math.round(geo.hi - p * (geo.hi - geo.lo))}</text>
                            </g>
                        );
                    })}
                    {ticks.map((p) => (
                        <text key={`x-${p}`} x={PAD.left + p * geo.cw} y={H - 10} textAnchor="middle" fontSize="11" fill="var(--c-text-2)">{Math.round(p * (geo.n - 1))}</text>
                    ))}
                    {showZero && <line x1={PAD.left} y1={geo.y(0)} x2={W - PAD.right} y2={geo.y(0)} stroke="var(--c-muted)" strokeWidth="1" strokeDasharray="4" />}
                    <polyline points={geo.points} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
                    {hover !== null && (
                        <>
                            <line x1={geo.x(hover)} y1={PAD.top} x2={geo.x(hover)} y2={H - PAD.bottom} stroke="var(--c-muted)" strokeWidth="1" strokeDasharray="4" />
                            <circle cx={geo.x(hover)} cy={geo.y(geo.mg[hover])} r="4.5" fill={color} stroke="white" strokeWidth="1.5" />
                        </>
                    )}
                    <text x={PAD.left - 52} y={PAD.top + geo.ch / 2} fontSize="11" fill="var(--c-text-2)" textAnchor="middle" transform={`rotate(-90 ${PAD.left - 52} ${PAD.top + geo.ch / 2})`}>mg</text>
                </svg>
            </div>
        </div>
    );
}

export default function AccelAxesChart({ entry }) {
    const axes = entry && entry.accelerometer && entry.accelerometer.axes;
    if (!axes) {
        return <div className="p-5 text-center text-[color:var(--c-text-2)]">No accelerometer data yet. Waiting for a complete dataset...</div>;
    }
    return (
        <div className="flex flex-col gap-5">
            <div className="text-[14px] text-[color:var(--c-text-2)]">
                Latest accelerometer dataset{entry.time ? ` (${entry.time})` : ''}: {entry.samples ? entry.samples.length : 0} samples = X {axes.x.count} + Y {axes.y.count} + Z {axes.z.count} | mg = (value - 2048) x {entry.accelerometer.mgPerCount}
            </div>
            {AXES.map((a) => axes[a.key] && <AxisPanel key={a.key} name={a.name} color={a.color} axis={axes[a.key]} />)}
        </div>
    );
}

// the newest complete entry of a history, when it is an accelerometer dataset (null otherwise)
export function latestAccelEntry(history) {
    const complete = (history || []).filter((p) => !p.isChunk);
    const last = complete[complete.length - 1];
    return last && last.accelerometer ? last : null;
}
