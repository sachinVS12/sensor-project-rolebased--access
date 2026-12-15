import { useState } from 'react';
import Modal from '../common/Modal';
import ChunkValuesGrid from './ChunkValuesGrid';
import { exportPayloadEntryXlsx } from '../../utils/exportPayloadHistory';
import { toast } from '../../utils/toast';

// small line preview of the samples (at most ~300 points are drawn)
function MiniChart({ samples }) {
    const W = 600, H = 120, PAD = 8;
    const step = Math.max(1, Math.ceil(samples.length / 300));
    const pts = samples.filter((_, i) => i % step === 0);
    let lo = Math.min(...pts), hi = Math.max(...pts);
    if (lo === hi) { lo -= 1; hi += 1; } // flat line: avoid dividing by zero
    const x = (i) => (pts.length === 1 ? W / 2 : PAD + (i * (W - 2 * PAD)) / (pts.length - 1));
    const y = (v) => H - PAD - ((v - lo) / (hi - lo)) * (H - 2 * PAD);
    return (
        <svg data-testid="mini-chart" viewBox={`0 0 ${W} ${H}`} className="w-full h-[120px] bg-[color:var(--c-surface-2)] border border-[color:var(--c-border)] rounded-[6px]" role="img" aria-label="Sample preview chart">
            {pts.length === 1
                ? <circle cx={x(0)} cy={y(pts[0])} r="3.5" fill="var(--c-accent)" />
                : <polyline fill="none" stroke="var(--c-accent)" strokeWidth="1.6" strokeLinejoin="round" points={pts.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} />}
        </svg>
    );
}

const stat = (label, value) => (
    <div className="py-2 px-3 bg-[color:var(--c-surface-2)] rounded-[8px] min-w-[84px]">
        <div className="text-[11px] text-[color:var(--c-muted)] uppercase [letter-spacing:0.04em]">{label}</div>
        <div className="text-[15px] font-bold text-[color:var(--c-text)]">{value === null || value === undefined || value === '' ? '-' : value}</div>
    </div>
);

// Popup opened by the eye icon of the Payload History table: a preview of one entry + a button that downloads it as Excel.
// `row` is a snapshot taken when the icon was clicked, so the popup does not change while new uplinks arrive.
export default function PayloadEntryPreviewModal({ row, device, onClose }) {
    const [busy, setBusy] = useState(false);
    const handleDownload = async () => {
        setBusy(true);
        try {
            const fileName = await exportPayloadEntryXlsx(row, device);
            if (fileName) toast.success(`Downloaded ${fileName}`);
        } catch (err) {
            console.error('Excel export failed:', err);
            toast.error('Could not create the Excel file');
        } finally {
            setBusy(false);
        }
    };

    const when = row.when ? row.when.toLocaleString() : row.time;

    return (
        <Modal title={`Sample preview - entry #${row.no}`} subtitle={`${device?.deviceName || ''} | ${when}`} onClose={onClose} maxWidth="980px">
            <div className="flex flex-wrap gap-2 mb-4">
                {stat('Type', row.type)}
                {row.chunks && stat('Chunks', row.chunks)}
                {stat('Samples', row.sampleCount)}
                {stat('Min', row.min)}
                {stat('Max', row.max)}
                {stat('Average', row.avg)}
                {stat('Battery', row.battery)}
            </div>

            {row.samples.length === 0 ? (
                <p className="text-[color:var(--c-muted)] text-center py-6 px-0 m-0">No samples in this entry.</p>
            ) : (
                <>
                    <MiniChart samples={row.samples} />
                    <ChunkValuesGrid row={row} />
                </>
            )}

            <div className="flex justify-end gap-2.5 mt-4.5">
                <button onClick={onClose} className="py-2 px-4.5 bg-[color:var(--c-surface)] text-[color:var(--c-text)] border border-[color:var(--c-border-strong)] rounded-[6px] cursor-pointer text-[14px] font-bold">
                    Close
                </button>
                <button
                    onClick={handleDownload}
                    disabled={busy}
                    aria-label="Download Excel file"
                    className={`flex items-center gap-2 py-2 px-4.5 text-white border-none rounded-[6px] text-[14px] font-bold ${busy ? 'bg-[#6aa97c]' : 'bg-[#188038]'} ${busy ? 'cursor-wait' : 'cursor-pointer'}`}
                >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                        <polyline points="7 10 12 15 17 10" />
                        <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                    {busy ? 'Preparing...' : 'Download'}
                </button>
            </div>
        </Modal>
    );
}
