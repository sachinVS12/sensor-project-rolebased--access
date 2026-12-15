import { useEffect, useState } from 'react';
import { cachedList, fetchList } from '../utils/listCache';
import { toast } from '../utils/toast';
import { copyText } from '../utils/keys';
import Modal from '../components/common/Modal';
import ListPager, { usePaging } from '../components/common/ListPager';
import { pageClass } from '../utils/layout';

// Application page - a read-only list of ALL the applications in ChirpStack (name, Application ID, devices, created).
// Nothing is added, edited or deleted here: an application is added with the + of a Group box on the Topology page,
// and edited / deleted from the eye of that Group. The Application ID shown here is the one to enter in Device Creation.

const APPS_URL = '/api/applications';
const NODES_URL = '/api/nodes';

const formatTime = (iso) => {
    if (!iso) return '-';
    const d = new Date(iso);
    return isNaN(d) ? '-' : d.toLocaleString();
};

const EyeIcon = () => (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" /><circle cx="12" cy="12" r="3" /></svg>
);

const TH = 'py-2.5 px-3 bg-[color:var(--c-header)] text-[color:var(--c-on-header)] text-[14px] font-bold border-b-2 border-b-[color:var(--c-header-line)] whitespace-nowrap';
const TD = 'py-2.5 px-3 border-b border-b-[color:var(--c-border)] text-[14px] leading-[1.4] text-[color:var(--c-text)] align-middle [overflow-wrap:anywhere]';

export default function ApplicationPage({ isCollapsed }) {
    const [applications, setApplications] = useState(() => cachedList(APPS_URL) || []);   // the last list shows at once
    const [devices, setDevices] = useState(() => cachedList(NODES_URL) || []);              // devices of the dashboard, counted per application
    const [loading, setLoading] = useState(() => !cachedList(APPS_URL));
    const [search, setSearch] = useState('');
    const [devicesModalApp, setDevicesModalApp] = useState(null);   // application whose devices are shown in the pop-up

    const loadApplications = async () => {
        setLoading(!cachedList(APPS_URL));
        try {
            fetchList(NODES_URL, setDevices).catch(() => {});   // started together, shown separately
            await fetchList(APPS_URL, setApplications);
        } catch (err) {
            if (!cachedList(APPS_URL)) setApplications([]);
            toast.error(err.message);
        } finally {
            setLoading(false);
        }
    };
    useEffect(() => { loadApplications(); }, []);

    const copyId = async (id) => {
        if (await copyText(id)) toast.success('Application ID copied');
        else toast.error('Could not copy. Select the ID and copy it by hand.');
    };

    const devicesOf = (appId) => devices.filter((d) => (d.applicationId || '').toLowerCase() === (appId || '').toLowerCase());

    const shown = applications.filter((a) => {
        const q = search.trim().toLowerCase();
        return !q || (a.name || '').toLowerCase().includes(q) || (a.id || '').toLowerCase().includes(q);
    });
    const paging = usePaging(shown);

    return (
        <div className={pageClass(isCollapsed)}>
            <h2 className="mb-5">Application</h2>

            <div className="bg-[color:var(--c-surface)] p-5 rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)]">
                <div className="flex justify-between items-center gap-3 mb-3 flex-wrap">
                    <h3 className="m-0 text-[color:var(--c-text-2)]">Application List</h3>
                    <div className="flex items-center gap-3 flex-wrap">
                        <input
                            className="block h-9.5 py-0 px-2.5 m-0 box-border border border-[color:var(--c-border-strong)] rounded-[6px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none w-[280px] max-w-full max-[480px]:w-full"
                            placeholder="Search by name or ID"
                            aria-label="Search applications"
                            value={search}
                            onChange={(e) => { setSearch(e.target.value); paging.setPage(1); }}
                        />
                        <button
                            type="button"
                            onClick={loadApplications}
                            disabled={loading}
                            className={`h-9.5 py-0 px-4.5 bg-[color:var(--c-surface)] text-[color:var(--c-accent2)] border border-[color:var(--c-accent2)] rounded-[6px] text-[14px] font-[inherit] ${loading ? 'cursor-default' : 'cursor-pointer'}`}
                        >{loading ? 'Loading...' : 'Refresh'}</button>
                    </div>
                </div>

                <div className="border border-[color:var(--c-border)] rounded-[8px] overflow-x-auto [-webkit-overflow-scrolling:touch]">
                    <table className="w-full border-collapse table-fixed min-w-[760px]">
                        <thead>
                            <tr>
                                <th className={`${TH} text-left w-[24%]`}>Name</th>
                                <th className={`${TH} text-left w-[42%]`}>Application ID</th>
                                <th className={`${TH} text-center w-[12%]`}>Device</th>
                                <th className={`${TH} text-left w-[22%]`}>Created</th>
                            </tr>
                        </thead>
                        <tbody className="[&>tr:last-child>td]:border-b-0">
                            {shown.length === 0 && (
                                <tr>
                                    <td colSpan={4} className="text-[14px] align-middle text-center text-[color:var(--c-muted)] py-6 px-3">
                                        {loading ? 'Loading...' : (applications.length === 0 ? 'No applications yet - add one with the + of a Group on the Topology page' : 'No application matches your search')}
                                    </td>
                                </tr>
                            )}
                            {paging.rows.map((a, i) => {
                                const count = devicesOf(a.id).length;
                                return (
                                    <tr key={a.id} className={i % 2 === 0 ? 'bg-[color:var(--c-surface)]' : 'bg-[color:var(--c-surface-2)]'}>
                                        <td className={`${TD} text-left font-semibold`}>{a.name}</td>
                                        <td className={`${TD} text-left`}>
                                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                                                <code className="text-[13px] text-[color:var(--c-text)] [overflow-wrap:anywhere]">{a.id}</code>
                                                <button
                                                    type="button"
                                                    onClick={() => copyId(a.id)}
                                                    title="Copy Application ID"
                                                    className="py-[3px] px-2.5 bg-[color:var(--c-surface)] text-[color:var(--c-accent2)] border border-[color:var(--c-accent2)] rounded-[4px] cursor-pointer text-[12px] leading-[1.3] shrink-0"
                                                >Copy</button>
                                            </div>
                                        </td>
                                        <td className={`${TD} text-center`}>
                                            <button
                                                type="button"
                                                onClick={() => setDevicesModalApp(a)}
                                                disabled={count === 0}
                                                title={count === 0 ? 'No devices in this application' : `View devices (${count})`}
                                                aria-label={`View devices of ${a.name}`}
                                                className={`relative w-8 h-8 p-0 bg-[color:var(--c-surface)] rounded-[50%] inline-flex items-center justify-center border ${count === 0 ? 'text-[color:var(--c-muted)] cursor-default border-[color:var(--c-border)]' : 'text-[color:var(--c-accent)] cursor-pointer border-[color:var(--c-border-strong)]'}`}
                                            >
                                                <EyeIcon />
                                                {count > 0 && (
                                                    <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 py-0 px-1 rounded-[999px] bg-[color:var(--c-accent)] text-[color:var(--c-on-accent)] text-[10px] font-bold leading-[16px] text-center box-border">{count}</span>
                                                )}
                                            </button>
                                        </td>
                                        <td className={`${TD} text-left`}>{formatTime(a.createdAt)}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>

                <ListPager paging={paging} total={shown.length} filteredFrom={applications.length} suffix="in ChirpStack" />
            </div>

            {devicesModalApp && (
                <Modal title="Devices" subtitle={devicesModalApp.name} onClose={() => setDevicesModalApp(null)} maxWidth="560px">
                    <table className="w-full border-collapse">
                        <thead>
                            <tr>
                                <th className={`${TH} text-left w-[40%]`}>Device name</th>
                                <th className={`${TH} text-left`}>Device EUI</th>
                            </tr>
                        </thead>
                        <tbody>
                            {devicesOf(devicesModalApp.id).map((d, i) => (
                                <tr key={d._id} className={i % 2 === 0 ? 'bg-[color:var(--c-surface)]' : 'bg-[color:var(--c-surface-2)]'}>
                                    <td className={`${TD} text-left font-semibold`}>{d.deviceName}</td>
                                    <td className={`${TD} text-left`}><code className="text-[13px] text-[color:var(--c-text)]">{d.devEui}</code></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </Modal>
            )}
        </div>
    );
}
