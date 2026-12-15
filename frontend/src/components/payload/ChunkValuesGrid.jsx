// Every chunk of an entry as a column with ALL its values listed underneath, in the order they were received.
// Same layout as the "Chunk values" sheet of the Excel download. The chunk header rows and the first column stay in view while scrolling.
const ROW_H = 30;
const LABEL_W = 116;
const COL_W = 96;

const cellBase = { boxSizing: 'border-box', height: `${ROW_H}px`, padding: '0 8px', textAlign: 'center', whiteSpace: 'nowrap', borderRight: '1px solid var(--c-border)', borderBottom: '1px solid var(--c-border)', fontSize: '13px' };

export function chunkBlocks(row) {
    return row.chunkList.length
        ? row.chunkList
        : [{ index: null, receivedAt: null, sampleCount: row.sampleCount, samples: row.samples }]; // no chunks (e.g. RAK5146): one column
}

export default function ChunkValuesGrid({ row }) {
    const blocks = chunkBlocks(row);
    const maxLen = blocks.reduce((n, b) => Math.max(n, b.samples.length), 0);
    const minOf = (v) => (v.length ? Math.min(...v) : '-');
    const maxOf = (v) => (v.length ? Math.max(...v) : '-');

    const labelCell = (text, top, extra = {}) => (
        <th scope="row" className={`box-border h-7.5 py-0 px-2 whitespace-nowrap border-r border-r-[color:var(--c-border)] border-b border-b-[color:var(--c-border)] text-[13px] sticky left-0 w-[116px] min-w-[116px] text-left bg-[color:var(--c-surface-2)] font-bold text-[color:var(--c-text)] ${top === undefined ? 'z-[2]' : 'z-[4]'}`} style={{ top: top, ...extra }}>{text}</th>
    );
    const headerRows = [
        { label: 'Chunk #', dark: true, value: (b) => (b.index === null ? 'Values' : b.index + 1) },
        { label: 'Received at', value: (b) => (b.receivedAt ? new Date(b.receivedAt).toLocaleTimeString() : '-') },
        { label: 'Samples', value: (b) => b.samples.length },
        { label: 'Min', value: (b) => minOf(b.samples) },
        { label: 'Max', value: (b) => maxOf(b.samples) }
    ];

    return (
        <div>
            <div data-testid="grid-total" className="mt-4 mx-0 mb-2 text-[13px] text-[color:var(--c-text)]">
                <strong>Total chunks: {row.chunkList.length}</strong> | <strong>Total samples: {row.sampleCount}</strong>
                <span className="text-[color:var(--c-muted)]"> | Every chunk is a column with all of its values. Scroll right and down. The Excel file has the same layout.</span>
            </div>
            <div data-testid="values-grid" className="overflow-auto max-h-[380px] border border-[color:var(--c-border-strong)] rounded-[6px]">
                <table className="border-separate [border-spacing:0]">
                    <thead>
                        {headerRows.map((hr, i) => (
                            <tr key={hr.label}>
                                {labelCell(hr.label, i * ROW_H, hr.dark ? { backgroundColor: 'var(--c-header)', color: 'var(--c-on-header)' } : {})}
                                {blocks.map((b, k) => (
                                    <th key={k} className={`box-border h-7.5 py-0 px-2 text-center whitespace-nowrap border-r border-r-[color:var(--c-border)] border-b border-b-[color:var(--c-border)] text-[13px] sticky z-[3] min-w-[96px] ${hr.dark ? 'bg-[color:var(--c-header)]' : 'bg-[color:var(--c-surface-2)]'} ${hr.dark ? 'text-[color:var(--c-on-header)]' : 'text-[color:var(--c-text)]'} ${hr.dark ? 'font-bold' : 'font-medium'}`} style={{ top: i * ROW_H }}>{hr.value(b)}</th>
                                ))}
                            </tr>
                        ))}
                    </thead>
                    <tbody>
                        {Array.from({ length: maxLen }, (_, v) => (
                            <tr key={v}>
                                {labelCell(`Value ${v + 1}`, undefined, { fontWeight: 400, color: 'var(--c-muted)', backgroundColor: 'var(--c-surface-2)' })}
                                {blocks.map((b, k) => (
                                    <td key={k} className={`box-border h-7.5 py-0 px-2 text-center whitespace-nowrap border-r border-r-[color:var(--c-border)] border-b border-b-[color:var(--c-border)] text-[13px] [font-family:monospace] ${b.samples[v] === undefined ? 'bg-[color:var(--c-surface-2)]' : (v % 2 ? 'bg-[color:var(--c-surface)]' : 'bg-[color:var(--c-surface-2)]')}`}>
                                        {b.samples[v] === undefined ? '' : b.samples[v]}
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
