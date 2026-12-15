import { useState } from 'react';
import PayloadSamplesChart from '../components/charts/PayloadSamplesChart';
import AccelAxesChart, { latestAccelEntry } from '../components/charts/AccelAxesChart';
import PayloadSamplesHistoryChart from '../components/charts/PayloadSamplesHistoryChart';
import PayloadHistoryTable from '../components/payload/PayloadHistoryTable';
import { exportPayloadHistoryXlsx } from '../utils/exportPayloadHistory';
import { toast } from '../utils/toast';
import { pageClass } from '../utils/layout';

// Payload view for one device - opened from the Tabular View icons.
// mode: 'history' = Payload History graph, 'latest' = Payload Latest graph
export default function PayloadViewPage({ device, mode, history = [], onExit, isCollapsed }) {
    const isHistory = mode === 'history';
    const [view, setView] = useState('graph'); // Payload History: 'graph' or 'table'

    const [exporting, setExporting] = useState(false);
    const handleExport = async () => {
        setExporting(true);
        try {
            const fileName = await exportPayloadHistoryXlsx(history, device);
            if (fileName) toast.success(`Exported ${history.length} entries to ${fileName}`);
            else toast.warning('No payload history to export yet');
        } catch (err) {
            console.error('Excel export failed:', err);
            toast.error('Could not create the Excel file');
        } finally {
            setExporting(false);
        }
    };

    // Latest: prefer the newest complete payload, otherwise the newest entry (chunk still arriving)
    const complete = history.filter(p => !p.isChunk);
    const latestOnly = complete.length ? [complete[complete.length - 1]] : history.slice(-1);
    // an accelerometer dataset is shown as three charts (X, Y, Z in mg) instead of one chart of 4096 raw samples
    const accelEntry = latestAccelEntry(history);

    return (
        <div className={pageClass(isCollapsed)}>
            <div className="flex justify-between items-center flex-wrap gap-3 mb-5">
                <h2 className="m-0 min-w-0">
                    {isHistory ? 'Payload History' : 'Payload Latest'} - {device ? device.deviceName : ''}
                </h2>
                <div className="flex items-center gap-3 flex-wrap justify-end">
                {isHistory && (
                    <>
                        <div role="tablist" aria-label="Payload History view" className="inline-flex border border-[color:var(--c-accent)] rounded-[6px] overflow-hidden">
                            <button role="tab" aria-selected={view === 'graph'} onClick={() => setView('graph')} className={`py-2 px-4 border-none cursor-pointer text-[14px] font-bold ${(view === 'graph') ? 'bg-[color:var(--c-accent)]' : 'bg-[color:var(--c-surface)]'} ${(view === 'graph') ? 'text-[color:var(--c-on-accent)]' : 'text-[color:var(--c-accent)]'}`}>Graph</button>
                            <button role="tab" aria-selected={view === 'table'} onClick={() => setView('table')} className={`py-2 px-4 border-none cursor-pointer text-[14px] font-bold ${(view === 'table') ? 'bg-[color:var(--c-accent)]' : 'bg-[color:var(--c-surface)]'} ${(view === 'table') ? 'text-[color:var(--c-on-accent)]' : 'text-[color:var(--c-accent)]'}`}>Table</button>
                        </div>
                        <button
                            onClick={handleExport}
                            disabled={history.length === 0 || exporting}
                            title="Download this payload history as an Excel file"
                            aria-label="Export to Excel"
                            className={`flex items-center gap-2 py-2 px-4 border-none rounded-[6px] text-[14px] font-bold ${history.length === 0 ? 'bg-[color:var(--c-border)]' : (exporting ? 'bg-[#6aa97c]' : 'bg-[#188038]')} ${history.length === 0 ? 'text-[color:var(--c-muted)]' : 'text-white'} ${history.length === 0 ? 'cursor-not-allowed' : (exporting ? 'cursor-wait' : 'cursor-pointer')}`}
                        >
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                <polyline points="7 10 12 15 17 10" />
                                <line x1="12" y1="15" x2="12" y2="3" />
                            </svg>
                            {exporting ? 'Preparing...' : 'Export to Excel'}
                        </button>
                    </>
                )}
                <button
                    onClick={onExit}
                    title="Exit to Tabular View"
                    aria-label="Exit to Tabular View"
                    className="flex items-center gap-2 py-2 px-4 bg-[color:var(--c-surface)] hover:bg-[color:color-mix(in_srgb,var(--c-danger)_14%,var(--c-surface))] text-[color:var(--c-danger)] border border-[color:var(--c-danger)] rounded-[6px] cursor-pointer text-[14px] font-bold"
                >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                        <polyline points="16 17 21 12 16 7" />
                        <line x1="21" y1="12" x2="9" y2="12" />
                    </svg>
                    Exit
                </button>
                </div>
            </div>

            <div className="bg-[color:var(--c-surface)] p-5 max-[480px]:p-3 min-w-0 rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)]">
                {history.length === 0 ? (
                    <p className="text-[color:var(--c-muted)] text-center py-10 px-0">
                        No payload received from this device yet. The graph appears when its next uplink arrives.
                    </p>
                ) : isHistory && view === 'table' ? (
                    <PayloadHistoryTable history={history} device={device} />
                ) : isHistory ? (
                    <PayloadSamplesHistoryChart payloadHistory={history} />
                ) : accelEntry ? (
                    <AccelAxesChart entry={accelEntry} />
                ) : (
                    <PayloadSamplesChart payloadHistory={latestOnly} />
                )}
            </div>
        </div>
    );
}
