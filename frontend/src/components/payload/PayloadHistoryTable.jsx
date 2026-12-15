import { useState } from 'react';
import { payloadHistoryRows, payloadHistoryTotals } from '../../utils/payload';
import PayloadEntryPreviewModal from './PayloadEntryPreviewModal';

const tdClass = 'py-2.5 px-3 border-b border-b-[color:var(--c-border)] text-[color:var(--c-text)] whitespace-nowrap';

const fmt = (v) => (v === null || v === undefined || v === '' ? '-' : v);
const fmtWhen = (r) => (r.when ? r.when.toLocaleString() : r.time || '-');

// Table of every entry in a device's Payload History (newest first).
// The eye icon of a row opens a popup with a preview of that entry's samples and a Download (Excel) button.
export default function PayloadHistoryTable({ history = [], device }) {
    const [preview, setPreview] = useState(null); // snapshot of the row being previewed
    const rows = payloadHistoryRows(history).reverse();
    const complete = rows.filter((r) => r.type === 'Complete').length;
    const totals = payloadHistoryTotals(rows);

    return (
        <div>
            <div className="text-[13px] text-[color:var(--c-text-2)] mb-2.5">
                {rows.length} entries ({complete} complete, {rows.length - complete} chunks) | <strong data-testid="total-chunks">Total chunks: {totals.chunks}</strong> | Total samples: {totals.samples} | Newest first. Click the eye icon to preview an entry.
            </div>
            <div className="overflow-auto max-h-[60vh] border border-[color:var(--c-border)] rounded-[6px]">
                <table className="w-full border-collapse">
                    <thead>
                        <tr>
                            {['#', 'Date & time', 'Type', 'Chunks', 'Samples', 'Min', 'Max', 'Average', 'Battery', 'Preview'].map((h) => <th key={h} className={`bg-[color:var(--c-header)] text-[color:var(--c-on-header)] p-3 font-bold border-b-2 border-b-[color:var(--c-header-line)] whitespace-nowrap sticky top-0 ${h === 'Preview' ? 'text-center' : 'text-left'}`}>{h}</th>)}
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((r, i) => (
                            <tr key={r.no} className={`${i % 2 ? 'bg-[color:var(--c-surface-2)]' : 'bg-[color:var(--c-surface)]'}`}>
                                <td className={tdClass}>{r.no}</td>
                                <td className={tdClass}>{fmtWhen(r)}</td>
                                <td className={tdClass}>
                                    <span className={`${r.type === 'Complete' ? 'inline-block py-0.5 px-2.5 rounded-[999px] text-[12px] font-bold bg-[color:color-mix(in_srgb,var(--c-success)_14%,var(--c-surface))] text-[color:var(--c-success)]' : 'inline-block py-0.5 px-2.5 rounded-[999px] text-[12px] font-bold bg-[color:color-mix(in_srgb,var(--c-warning)_14%,var(--c-surface))] text-[color:var(--c-warning)]'}`}>{r.type}</span>
                                </td>
                                <td className={tdClass}>{fmt(r.chunks)}</td>
                                <td className={tdClass}>{r.sampleCount}</td>
                                <td className={tdClass}>{fmt(r.min)}</td>
                                <td className={tdClass}>{fmt(r.max)}</td>
                                <td className={tdClass}>{fmt(r.avg)}</td>
                                <td className={tdClass}>{fmt(r.battery)}</td>
                                <td className={`${tdClass} text-center`}>
                                    <button
                                        onClick={() => setPreview(r)}
                                        title={`Preview the samples of entry ${r.no}`}
                                        aria-label={`Preview entry ${r.no}`}
                                        className="bg-transparent hover:bg-[color:var(--c-tint)] border-none cursor-pointer p-1 rounded-[4px] leading-[0]"
                                    >
                                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#1a73e8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                                            <circle cx="12" cy="12" r="3" />
                                        </svg>
                                    </button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {preview && <PayloadEntryPreviewModal row={preview} device={device} onClose={() => setPreview(null)} />}
        </div>
    );
}
