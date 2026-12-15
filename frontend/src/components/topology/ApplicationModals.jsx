import { useEffect, useRef, useState } from 'react';
import Modal from '../common/Modal';
import { MODAL_BTN, MODAL_BTN_CANCEL, MODAL_BTN_PRIMARY } from '../common/modalClasses';
import { cachedList, fetchList, forgetList, rememberList } from '../../utils/listCache';
import { toast } from '../../utils/toast';
import { copyText } from '../../utils/keys';
import ListPager, { usePaging } from '../common/ListPager';
import { confirmDialog } from '../../utils/confirm';

// The application pop-ups of the Group box on the Topology page (they replace the Application page of the sidebar):
//   mode 'create' = the "+" of the Group box: the Add application pop-up; the new application is added to that Group (onCreated)
//   mode 'list'   = the eye of the Group box: the applications of THAT Group only (applicationIds), with Application ID + Copy, devices, Edit, Delete.
//                   There is no add button in the list: applications are added with the + of the Group.
// Applications live in ChirpStack (a device belongs to one application), so everything talks to ChirpStack through the backend
// (/api/applications). The Application ID shown in the list is the one to enter as "Application ID" in Device Creation.
// onOpenDeviceCreation({ applicationId }) / ({ device }) opens Device Creation with that application / device.

const APPS_URL = '/api/applications';
const NODES_URL = '/api/nodes';
const emptyForm = { name: '', description: '' };

const formatTime = (iso) => {
    if (!iso) return '-';
    const d = new Date(iso);
    return isNaN(d) ? '-' : d.toLocaleString();
};

const iconProps = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const PlusIcon = ({ size = 18 }) => (<svg {...iconProps} width={size} height={size}><path d="M12 5v14" /><path d="M5 12h14" /></svg>);
const EditIcon = () => (<svg {...iconProps}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>);
const TrashIcon = () => (<svg {...iconProps}><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /></svg>);
const EyeIcon = () => (<svg {...iconProps} width="17" height="17"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" /><circle cx="12" cy="12" r="3" /></svg>);

const FIELD = 'block w-full h-9.5 py-0 px-2.5 m-0 box-border border border-[color:var(--c-border-strong)] rounded-[6px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none focus:border-[color:var(--c-accent)]';
const TH = 'py-2.5 px-3 bg-[color:var(--c-header)] text-[color:var(--c-on-header)] text-[14px] font-bold border-b-2 border-b-[color:var(--c-header-line)] whitespace-nowrap';
const TD = 'py-2.5 px-3 border-b border-b-[color:var(--c-border)] text-[14px] leading-[1.4] text-[color:var(--c-text)] align-middle [overflow-wrap:anywhere]';
const ICON_BTN = 'w-8 h-8 p-0 inline-flex items-center justify-center border-none rounded-[6px] text-white';

export default function ApplicationModals({ mode, groupName = '', applicationIds = [], onCreated, onDeleted, onClose, onOpenDeviceCreation }) {
    const isList = mode === 'list';
    const [applications, setApplications] = useState(() => cachedList(APPS_URL) || []);   // the last list shows at once
    const [devices, setDevices] = useState(() => cachedList(NODES_URL) || []);              // devices of the dashboard, counted per application
    const [loading, setLoading] = useState(() => isList && !cachedList(APPS_URL));
    const [search, setSearch] = useState('');
    const [devicesModalApp, setDevicesModalApp] = useState(null);   // application whose devices are shown in the pop-up

    const [showForm, setShowForm] = useState(mode === 'create');    // the add / edit pop-up is open (the "+" opens it straight away)
    const [editingId, setEditingId] = useState(null);                // null = adding a new application, otherwise the one being edited
    const [form, setForm] = useState(emptyForm);
    const [saving, setSaving] = useState(false);
    const [busyId, setBusyId] = useState(null);                      // application being loaded for edit / deleted
    const confirming = useRef(false);                                // a question is open: Esc must close only the question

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
    useEffect(() => { if (isList) loadApplications(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

    const isEdit = editingId !== null;
    const setField = (field) => (e) => setForm((prev) => ({ ...prev, [field]: e.target.value }));

    const copyId = async (id) => {
        if (await copyText(id)) toast.success('Application ID copied');
        else toast.error('Could not copy. Select the ID and copy it by hand.');
    };

    const closeForm = () => {
        if (saving) return;
        setShowForm(false);
        setEditingId(null);
        setForm(emptyForm);
        if (!isList) onClose();   // the "+" pop-up is only the form
    };

    // Edit: load the application from ChirpStack, then open the pop-up with its values
    const startEdit = async (a) => {
        setBusyId(a.id);
        try {
            const res = await fetch(`/api/applications/${a.id}`);
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'Failed to load application');
            setForm({ name: data.name || '', description: data.description || '' });
            setEditingId(a.id);
            setShowForm(true);
        } catch (err) {
            toast.error(err.message);
        } finally {
            setBusyId(null);
        }
    };

    // Submit: creates the application in ChirpStack, or saves the changes of the edited one
    const saveApplication = async (e) => {
        e.preventDefault();
        if (saving) return;
        if (!form.name.trim()) { toast.error('Name is required'); return; }
        setSaving(true);
        try {
            const res = await fetch(isEdit ? `/api/applications/${editingId}` : '/api/applications', {
                method: isEdit ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: form.name.trim(), description: form.description.trim() })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || `Failed to ${isEdit ? 'update' : 'create'} application`);
            toast.success(`Application "${data.name}" ${isEdit ? 'updated' : 'created'} in ChirpStack.`);
            forgetList(APPS_URL);   // the list changed: never show the old one
            if (!isEdit && data.id && onCreated) onCreated({ id: data.id, name: data.name });   // the Group of the + keeps it
            setSaving(false);
            setShowForm(false);
            setEditingId(null);
            setForm(emptyForm);
            if (isList) { setLoading(true); await loadApplications(); } else onClose();
        } catch (err) {
            toast.error(err.message);
            setSaving(false);
        }
    };

    const devicesOf = (appId) => devices.filter((d) => (d.applicationId || '').toLowerCase() === (appId || '').toLowerCase());

    // Delete: asks first (ChirpStack removes the devices of the application too)
    const handleDelete = async (a) => {
        const deviceCount = devicesOf(a.id).length;
        confirming.current = true;
        const ok = await confirmDialog({
            title: 'Delete application?',
            message: `"${a.name}" will be deleted from ChirpStack together with all its devices${deviceCount > 0 ? `, including the ${deviceCount} device${deviceCount === 1 ? '' : 's'} saved in the dashboard` : ''}. This cannot be undone.`,
            confirmText: 'Delete'
        });
        setTimeout(() => { confirming.current = false; }, 0);
        if (!ok) return;
        setBusyId(a.id);
        try {
            const res = await fetch(`/api/applications/${a.id}`, { method: 'DELETE' });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'Failed to delete application');
            setApplications((list) => { const next = list.filter((x) => x.id !== a.id); rememberList(APPS_URL, next); return next; });
            forgetList(NODES_URL);   // its devices are gone too
            setDevices((list) => list.filter((d) => (d.applicationId || '').toLowerCase() !== a.id.toLowerCase()));
            if (onDeleted) onDeleted(a.id);   // the Group forgets it
            toast.success('Deleted successfully');
        } catch (err) {
            toast.error(err.message);
        } finally {
            setBusyId(null);
        }
    };

    // only the applications of this Group (the ones created from its +)
    const mine = new Set(applicationIds.map((id) => String(id).toLowerCase()));
    const ofGroup = applications.filter((a) => mine.has(String(a.id).toLowerCase()));
    const shown = ofGroup.filter((a) => {
        const q = search.trim().toLowerCase();
        return !q || (a.name || '').toLowerCase().includes(q) || (a.id || '').toLowerCase().includes(q);
    });

    // pagination: the search narrows the list first, then the list is cut into pages (ListPager)
    const paging = usePaging(shown);
    const { rows } = paging;

    const openDeviceCreation = (preset) => {
        onClose();
        if (onOpenDeviceCreation) onOpenDeviceCreation(preset);
    };

    const deviceCell = (a) => {
        const count = devicesOf(a.id).length;
        return (
            <div className="flex items-center justify-center gap-2">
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
                <button
                    type="button"
                    onClick={() => openDeviceCreation({ applicationId: a.id })}
                    title="Add a device to this application"
                    aria-label={`Add a device to ${a.name}`}
                    className="w-8 h-8 p-0 inline-flex items-center justify-center bg-[color:var(--c-accent2)] text-[color:var(--c-on-accent)] border-none rounded-[50%] cursor-pointer"
                ><PlusIcon size={16} /></button>
            </div>
        );
    };

    const idCell = (a) => (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <code className="text-[13px] text-[color:var(--c-text)] [overflow-wrap:anywhere]">{a.id}</code>
            <button
                type="button"
                onClick={() => copyId(a.id)}
                title="Copy Application ID"
                className="py-[3px] px-2.5 bg-[color:var(--c-surface)] text-[color:var(--c-accent2)] border border-[color:var(--c-accent2)] rounded-[4px] cursor-pointer text-[12px] leading-[1.3] shrink-0"
            >Copy</button>
        </div>
    );

    return (
        <>
            {isList && (
                <Modal
                    title="Applications"
                    subtitle={groupName ? `Applications of ${groupName}. Use an Application ID when you create a device.` : 'Use an Application ID when you create a device.'}
                    // while the form, the devices or a question is open, Esc closes only that one
                    onClose={() => { if (!showForm && !devicesModalApp && !confirming.current) onClose(); }}
                    maxWidth="980px"
                >
                    <div className="flex justify-between items-center gap-3 mb-3 flex-wrap">
                        <input
                            className={`${FIELD} w-[280px] max-w-full max-[480px]:w-full`}
                            placeholder="Search by name or ID"
                            aria-label="Search applications"
                            value={search}
                            onChange={(e) => { setSearch(e.target.value); paging.setPage(1); }}
                        />
                        <div className="flex items-center gap-3 flex-wrap">
                            <button
                                type="button"
                                onClick={loadApplications}
                                disabled={loading}
                                className={`h-9.5 py-0 px-4.5 bg-[color:var(--c-surface)] text-[color:var(--c-accent2)] border border-[color:var(--c-accent2)] rounded-[6px] text-[14px] font-[inherit] ${loading ? 'cursor-default' : 'cursor-pointer'}`}
                            >{loading ? 'Loading...' : 'Refresh'}</button>
                        </div>
                    </div>

                    <div className="border border-[color:var(--c-border)] rounded-[8px] overflow-x-auto [-webkit-overflow-scrolling:touch]">
                        <table className="w-full border-collapse table-fixed min-w-[820px]">
                            <thead>
                                <tr>
                                    <th className={`${TH} text-left w-[20%]`}>Name</th>
                                    <th className={`${TH} text-left w-[36%]`}>Application ID</th>
                                    <th className={`${TH} text-center w-[13%]`}>Device</th>
                                    <th className={`${TH} text-left w-[18%]`}>Created</th>
                                    <th className={`${TH} text-center w-[13%]`}>Actions</th>
                                </tr>
                            </thead>
                            <tbody className="[&>tr:last-child>td]:border-b-0">
                                {shown.length === 0 && (
                                    <tr>
                                        <td colSpan={5} className="text-[14px] align-middle text-center text-[color:var(--c-muted)] py-6 px-3">
                                            {loading ? 'Loading...' : (ofGroup.length === 0 ? 'No application in this Group yet - click the + on the Group to add one' : 'No application matches your search')}
                                        </td>
                                    </tr>
                                )}
                                {rows.map((a, i) => (
                                    <tr key={a.id} className={i % 2 === 0 ? 'bg-[color:var(--c-surface)]' : 'bg-[color:var(--c-surface-2)]'}>
                                        <td className={`${TD} text-left font-semibold`}>{a.name}</td>
                                        <td className={`${TD} text-left`}>{idCell(a)}</td>
                                        <td className={`${TD} text-center`}>{deviceCell(a)}</td>
                                        <td className={`${TD} text-left`}>{formatTime(a.createdAt)}</td>
                                        <td className={`${TD} text-center`}>
                                            <div className="flex items-center justify-center gap-2">
                                                <button type="button" onClick={() => startEdit(a)} disabled={busyId === a.id} className={`${ICON_BTN} bg-[#f39c12] ${busyId === a.id ? 'cursor-not-allowed opacity-[0.45]' : 'cursor-pointer'}`} title="Edit application" aria-label={`Edit ${a.name}`}><EditIcon /></button>
                                                <button type="button" onClick={() => handleDelete(a)} disabled={busyId === a.id} className={`${ICON_BTN} bg-[#e74c3c] ${busyId === a.id ? 'cursor-not-allowed opacity-[0.45]' : 'cursor-pointer'}`} title="Delete application" aria-label={`Delete ${a.name}`}><TrashIcon /></button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <ListPager paging={paging} total={shown.length} filteredFrom={ofGroup.length} suffix="in this Group" />
                </Modal>
            )}

            {showForm && (
                <Modal
                    title={isEdit ? 'Edit application' : 'Add application'}
                    subtitle={isEdit ? 'Changes are saved to ChirpStack' : `It is created in ChirpStack${groupName ? ` and added to ${groupName}` : ''}`}
                    onClose={closeForm}
                    maxWidth="480px"
                >
                    <form onSubmit={saveApplication} className="flex flex-col gap-4">
                        <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-[color:var(--c-text-2)]">
                            Name
                            <input className={FIELD} type="text" placeholder="e.g. Temperature sensors" maxLength={100} required autoFocus value={form.name} onChange={setField('name')} />
                        </label>
                        <div className="flex justify-end gap-3 mt-1.5 max-[420px]:flex-col-reverse max-[420px]:[&>button]:w-full">
                            <button type="button" onClick={closeForm} disabled={saving} className={`${MODAL_BTN} ${MODAL_BTN_CANCEL}`}>Cancel</button>
                            <button type="submit" disabled={saving} className={`${MODAL_BTN} ${MODAL_BTN_PRIMARY} ${saving ? 'opacity-[0.6]' : ''}`}>{saving ? 'Saving...' : (isEdit ? 'Save' : 'Create')}</button>
                        </div>
                    </form>
                </Modal>
            )}

            {devicesModalApp && (
                <Modal title="Devices" subtitle={devicesModalApp.name} onClose={() => setDevicesModalApp(null)} maxWidth="560px">
                    <table className="w-full border-collapse">
                        <thead>
                            <tr>
                                <th className={`${TH} text-left w-[40%]`}>Device name</th>
                                <th className={`${TH} text-left`}>Device EUI</th>
                                <th className={TH}></th>
                            </tr>
                        </thead>
                        <tbody>
                            {devicesOf(devicesModalApp.id).map((d, i) => (
                                <tr key={d._id} className={i % 2 === 0 ? 'bg-[color:var(--c-surface)]' : 'bg-[color:var(--c-surface-2)]'}>
                                    <td className={`${TD} text-left font-semibold`}>{d.deviceName}</td>
                                    <td className={`${TD} text-left`}><code className="text-[13px] text-[color:var(--c-text)]">{d.devEui}</code></td>
                                    <td className={`${TD} text-right`}>
                                        <button
                                            type="button"
                                            onClick={() => { setDevicesModalApp(null); openDeviceCreation({ device: d }); }}
                                            title="Open this device in Device Creation"
                                            className="py-1 px-3 bg-[#f39c12] text-white border-none rounded-[4px] cursor-pointer text-[12px]"
                                        >Edit</button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </Modal>
            )}
        </>
    );
}
