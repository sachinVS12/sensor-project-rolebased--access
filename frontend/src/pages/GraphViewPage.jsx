import SimpleLineChart from '../components/charts/SimpleLineChart';
import PayloadSamplesChart from '../components/charts/PayloadSamplesChart';
import AccelAxesChart, { latestAccelEntry } from '../components/charts/AccelAxesChart';
import PayloadSamplesHistoryChart from '../components/charts/PayloadSamplesHistoryChart';
import { pageClass } from '../utils/layout';

// Graph View Page Component
export default function GraphViewPage({ isConnected, sensorData, rssiHistory, snrHistory, payloadHistory, error, messageCount, logs, exportToExcel, isCollapsed, topics = [], selectedTopic = 'all', onSelectTopic }) {
    // an accelerometer dataset is shown as three charts (X, Y, Z in mg) instead of one chart of 4096 raw samples
    const accelEntry = latestAccelEntry(payloadHistory);

    return (
        <div className={pageClass(isCollapsed)}>
            <div className="bg-[color:var(--c-surface)] py-[15px] px-5 max-[480px]:px-3.5 rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)] mb-5 flex items-center gap-3 flex-wrap">
                <label className="font-bold text-[color:var(--c-text)]">Device</label>
                <select
                    value={selectedTopic}
                    onChange={(e) => onSelectTopic && onSelectTopic(e.target.value)}
                    className="py-2 px-3 rounded-[4px] border border-[color:var(--c-border)] min-w-[min(320px,100%)] max-w-full max-[480px]:w-full"
                >
                    <option value="all">All devices</option>
                    {topics.map((t) => (
                        <option key={t.devEui} value={String(t.devEui || '').toLowerCase()}>
                            {t.deviceName} - {t.devEui}
                        </option>
                    ))}
                </select>
                <span className="text-[12px] text-[color:var(--c-text-2)]">
                    {selectedTopic === 'all' ? 'Showing data from every saved device' : 'Showing data from the selected device only'}
                </span>
            </div>

            <div className="mb-5 text-[12px] text-[color:var(--c-text-2)]">
                Messages received: {messageCount} | RSSI points: {rssiHistory.length} | SNR points: {snrHistory.length} | Payloads: {payloadHistory.length} | Total samples: {payloadHistory.reduce((sum, p) => sum + (p.samples?.length || 0), 0)}
            </div>

            {!sensorData && !error && (
                <div className="card text-center p-10 bg-[color:var(--c-surface)] rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)]">
                    <h2>Waiting for sensor data...</h2>
                    <p className="text-[color:var(--c-text-2)] mt-2.5">
                        {isConnected
                            ? 'Connected to the server. Waiting for device uplinks...'
                            : 'Not connected to the server (WebSocket). Check that the backend is running and reload this page.'}
                    </p>
                </div>
            )}

            {sensorData && (
                <div className="grid [grid-template-columns:repeat(auto-fit,_minmax(min(250px,_100%),_1fr))] gap-5 mb-7.5">
                    <div className="bg-[color:var(--c-surface)] p-5 max-[480px]:p-3.5 min-w-0 rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)]">
                        <h3 className="mt-0 mr-0 mb-2.5 ml-0 text-[color:var(--c-text-2)] text-[14px]">Device</h3>
                        <div className="text-[24px] font-bold text-[color:var(--c-text)]">{sensorData.deviceName}</div>
                    </div>
                    <div className="bg-[color:var(--c-surface)] p-5 max-[480px]:p-3.5 min-w-0 rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)]">
                        <h3 className="mt-0 mr-0 mb-2.5 ml-0 text-[color:var(--c-text-2)] text-[14px]">RSSI</h3>
                        <div className="metric-value">{sensorData.rssi} dBm</div>
                    </div>
                    <div className="bg-[color:var(--c-surface)] p-5 max-[480px]:p-3.5 min-w-0 rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)]">
                        <h3 className="mt-0 mr-0 mb-2.5 ml-0 text-[color:var(--c-text-2)] text-[14px]">SNR</h3>
                        <div className="metric-value">{sensorData.snr} dB</div>
                    </div>
                    <div className="bg-[color:var(--c-surface)] p-5 max-[480px]:p-3.5 min-w-0 rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)]">
                        <h3 className="mt-0 mr-0 mb-2.5 ml-0 text-[color:var(--c-text-2)] text-[14px]">Last Update</h3>
                        <div className="metric-value">{new Date(sensorData.timestamp).toLocaleString()}</div>
                    </div>
                </div>
            )}

            <div className="bg-[color:var(--c-surface)] p-5 max-[480px]:p-3.5 min-w-0 rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)] mb-5">
                <h2 className="mt-0 mr-0 mb-[15px] ml-0">RSSI History (dBm)</h2>
                <SimpleLineChart data={rssiHistory} dataKey="rssi" color="#8884d8" />
            </div>

            <div className="bg-[color:var(--c-surface)] p-5 max-[480px]:p-3.5 min-w-0 rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)] mb-5">
                <h2 className="mt-0 mr-0 mb-[15px] ml-0">SNR History (dB)</h2>
                <SimpleLineChart data={snrHistory} dataKey="snr" color="#82ca9d" />
            </div>

            <div className="bg-[color:var(--c-surface)] p-5 max-[480px]:p-3.5 min-w-0 rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)] mb-5">
                <div className="flex justify-between items-center flex-wrap gap-3 mb-[15px]">
                    <h2 className="m-0">Payload Samples History (with gaps)</h2>
                    <button
                        onClick={exportToExcel}
                        className="py-2 px-4 bg-[#4CAF50] text-white border-none rounded-[4px] cursor-pointer text-[14px] font-bold"
                    >
                        Export to Excel
                    </button>
                </div>
                <PayloadSamplesHistoryChart payloadHistory={payloadHistory} />
            </div>

            <div className="bg-[color:var(--c-surface)] p-5 max-[480px]:p-3.5 min-w-0 rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)] mb-5">
                <h2 className="mt-0 mr-0 mb-[15px] ml-0">{accelEntry ? 'Accelerometer X / Y / Z (Latest)' : 'Payload Samples (Latest)'}</h2>
                {accelEntry ? <AccelAxesChart entry={accelEntry} /> : <PayloadSamplesChart payloadHistory={payloadHistory} />}
            </div>

            <div className="bg-[color:var(--c-surface)] p-5 max-[480px]:p-3.5 min-w-0 rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)] mb-5">
                <h2 className="mt-0 mr-0 mb-[15px] ml-0">Server Console Logs</h2>
                <div className="bg-[#1e1e1e] text-[#d4d4d4] p-[15px] rounded-[5px] [font-family:monospace] text-[12px] max-h-[300px] overflow-y-auto">
                    {logs.length === 0 ? <div className="text-[color:var(--c-muted)]">No logs yet. (The server sends its log to the browser only when BROWSER_LOG_STREAM=true is set in backend/.env.)</div> : logs.map((log, index) => (
                        <div key={index} className="mb-1">
                            <span className="text-[color:var(--c-muted)]">[{log.timestamp}]</span> {log.message}
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}
