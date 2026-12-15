import { useEffect, useState } from 'react';
import { cachedList, fetchList, forgetList, rememberList } from '../utils/listCache';
import { toast } from '../utils/toast';
import { confirmDialog } from '../utils/confirm';
import Modal from '../components/common/Modal';
import { MODAL_BTN, MODAL_BTN_CANCEL, MODAL_BTN_PRIMARY } from '../components/common/modalClasses';
import { pageClass } from '../utils/layout';

// Device Profile page - the device profile list.
// Profiles live in ChirpStack, so everything here talks to ChirpStack through the backend (/api/device-profiles).
// The small "+ Device Profile" button under the table and the pencil icon of a row both open the same pop-up window
// (add / edit); the table itself is never edited in place.

const REGIONS = ['EU868', 'US915', 'CN779', 'EU433', 'AU915', 'CN470', 'AS923', 'AS923_2', 'AS923_3', 'AS923_4', 'KR920', 'IN865', 'RU864', 'ISM2400'];
const MAC_VERSIONS = [
    { value: 'LORAWAN_1_0_0', label: 'LoRaWAN 1.0.0' },
    { value: 'LORAWAN_1_0_1', label: 'LoRaWAN 1.0.1' },
    { value: 'LORAWAN_1_0_2', label: 'LoRaWAN 1.0.2' },
    { value: 'LORAWAN_1_0_3', label: 'LoRaWAN 1.0.3' },
    { value: 'LORAWAN_1_0_4', label: 'LoRaWAN 1.0.4' },
    { value: 'LORAWAN_1_1_0', label: 'LoRaWAN 1.1.0' }
];
const REG_PARAMS = [
    { value: 'A', label: 'A' },
    { value: 'B', label: 'B' },
    { value: 'RP002_1_0_0', label: 'RP002-1.0.0' },
    { value: 'RP002_1_0_1', label: 'RP002-1.0.1' },
    { value: 'RP002_1_0_2', label: 'RP002-1.0.2' },
    { value: 'RP002_1_0_3', label: 'RP002-1.0.3' },
    { value: 'RP002_1_0_4', label: 'RP002-1.0.4' }
];
const CODECS = [
    { value: 'NONE', label: 'None' },
    { value: 'CAYENNE_LPP', label: 'Cayenne LPP' },
    { value: 'JS', label: 'JavaScript functions' }
];

const emptyForm = {
    name: '',
    description: '',
    region: 'IN865',
    macVersion: 'LORAWAN_1_0_3',
    regParamsRevision: 'A',
    uplinkInterval: '3600',
    deviceStatusReqInterval: '1',
    supportsOtaa: true,
    supportsClassB: false,
    supportsClassC: false,
    classCTimeout: '5',
    flushQueueOnActivate: true,
    payloadCodecRuntime: 'NONE',
    payloadCodecScript: ''
};

const labelOf = (list, value) => (list.find(o => o.value === value) || {}).label || value || '-';

const classesOf = (p) => ['A', p.supportsClassB && 'B', p.supportsClassC && 'C'].filter(Boolean).join(', ');

const formatTime = (iso) => {
    if (!iso) return '-';
    const d = new Date(iso);
    return isNaN(d) ? '-' : d.toLocaleString();
};

const iconProps = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const PlusIcon = ({ size = 18 }) => (<svg {...iconProps} width={size} height={size}><path d="M12 5v14" /><path d="M5 12h14" /></svg>);
const EditIcon = () => (<svg {...iconProps}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>);
const TrashIcon = () => (<svg {...iconProps}><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /></svg>);

// fixed column widths (they add up to 100%), so the headers and the cells always line up; OTAA and Actions are centred
const COLUMNS = [
    { key: 'name', label: 'Name', width: '19%', align: 'left' },
    { key: 'region', label: 'Region', width: '10%', align: 'left' },
    { key: 'macVersion', label: 'MAC version', width: '14%', align: 'left' },
    { key: 'regParams', label: 'Reg. params', width: '13%', align: 'left' },
    { key: 'otaa', label: 'OTAA', width: '8%', align: 'center' },
    { key: 'classes', label: 'Classes', width: '9%', align: 'left' },
    { key: 'created', label: 'Created', width: '15%', align: 'left' },
    { key: 'actions', label: 'Actions', width: '12%', align: 'center' },
];

const PROFILES_URL = '/api/device-profiles';

export default function DeviceProfilePage({ isCollapsed }) {
    const [profiles, setProfiles] = useState(() => cachedList(PROFILES_URL) || []);   // the last list shows at once
    const [loading, setLoading] = useState(() => !cachedList(PROFILES_URL));
    const [search, setSearch] = useState('');
    const [busyId, setBusyId] = useState(null);       // profile being loaded for edit / deleted

    const [showForm, setShowForm] = useState(false);   // the add / edit pop-up window is open
    const [editingId, setEditingId] = useState(null);  // null = adding a new profile, otherwise the one being edited
    const [form, setForm] = useState(emptyForm);
    const [saving, setSaving] = useState(false);

    const isEdit = editingId !== null;
    const setField = (key, value) => setForm(f => ({ ...f, [key]: value }));

    const loadProfiles = async () => {
        setLoading(!cachedList(PROFILES_URL));   // the list shown last time stays on screen; "Loading..." only when there is none
        try {
            await fetchList(PROFILES_URL, setProfiles);
        } catch (err) {
            if (!cachedList(PROFILES_URL)) setProfiles([]);
            toast.error(err.message);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { loadProfiles(); }, []);

    const openCreate = () => {
        setEditingId(null);
        setForm(emptyForm);
        setShowForm(true);
    };

    const closeForm = () => {
        if (saving) return;
        setShowForm(false);
        setEditingId(null);
        setForm(emptyForm);
    };

    // Edit: load the full profile from ChirpStack, then open the pop-up window with its values
    const handleEdit = async (p) => {
        setBusyId(p.id);
        try {
            const res = await fetch(`/api/device-profiles/${p.id}`);
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'Failed to load device profile');
            setForm({
                ...emptyForm,
                name: data.name,
                description: data.description,
                region: data.region || emptyForm.region,
                macVersion: data.macVersion || emptyForm.macVersion,
                regParamsRevision: data.regParamsRevision || emptyForm.regParamsRevision,
                uplinkInterval: String(data.uplinkInterval ?? emptyForm.uplinkInterval),
                deviceStatusReqInterval: String(data.deviceStatusReqInterval ?? 0),
                supportsOtaa: data.supportsOtaa,
                supportsClassB: data.supportsClassB,
                supportsClassC: data.supportsClassC,
                classCTimeout: String(data.classCTimeout || emptyForm.classCTimeout),
                flushQueueOnActivate: data.flushQueueOnActivate,
                payloadCodecRuntime: data.payloadCodecRuntime,
                payloadCodecScript: data.payloadCodecScript
            });
            setEditingId(p.id);
            setShowForm(true);
        } catch (err) {
            toast.error(err.message);
        } finally {
            setBusyId(null);
        }
    };

    // Submit of the pop-up window: creates the profile in ChirpStack, or saves the changes of the edited one
    const handleSubmit = async (e) => {
        e.preventDefault();
        if (saving) return;
        if (!form.name.trim()) {
            toast.error('Name is required');
            return;
        }
        setSaving(true);
        try {
            const res = await fetch(isEdit ? `/api/device-profiles/${editingId}` : '/api/device-profiles', {
                method: isEdit ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ...form,
                    name: form.name.trim(),
                    description: form.description.trim(),
                    uplinkInterval: Number(form.uplinkInterval),
                    deviceStatusReqInterval: Number(form.deviceStatusReqInterval),
                    classCTimeout: Number(form.classCTimeout)
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || `Failed to ${isEdit ? 'update' : 'create'} device profile`);
            toast.success(`Device profile "${data.name}" ${isEdit ? 'updated' : 'created'} in ChirpStack.`);
            setShowForm(false);
            setEditingId(null);
            setForm(emptyForm);
            forgetList(PROFILES_URL);   // the list changed: never show the old one
            setLoading(true);
            await loadProfiles();
        } catch (err) {
            toast.error(err.message);
        } finally {
            setSaving(false);
        }
    };

    // Delete: asks first, then removes the profile from ChirpStack
    const handleDelete = async (p) => {
        const ok = await confirmDialog({
            title: 'Delete device profile?',
            message: `"${p.name}" will be deleted from ChirpStack. This cannot be undone.`,
            confirmText: 'Delete'
        });
        if (!ok) return;
        setBusyId(p.id);
        try {
            const res = await fetch(`/api/device-profiles/${p.id}`, { method: 'DELETE' });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'Failed to delete device profile');
            setProfiles(list => { const next = list.filter(x => x.id !== p.id); rememberList(PROFILES_URL, next); return next; });
            toast.success(`Device profile "${p.name}" deleted from ChirpStack.`);
        } catch (err) {
            toast.error(err.message);
        } finally {
            setBusyId(null);
        }
    };

    const shown = profiles.filter(p => {
        const q = search.trim().toLowerCase();
        return !q || (p.name || '').toLowerCase().includes(q) || (p.region || '').toLowerCase().includes(q);
    });

    // ---- styles ----
    const alignClass = (key) => (COLUMNS.find((c) => c.key === key).align === 'center' ? 'text-center' : 'text-left');
    const thClass = (key) => `py-2.5 px-3 ${alignClass(key)} bg-[color:var(--c-header)] text-[color:var(--c-on-header)] text-[14px] font-bold border-b-2 border-b-[color:var(--c-header-line)] whitespace-nowrap`;
    const tdClass = (key) => `py-2.5 px-3 ${alignClass(key)} border-b border-b-[color:var(--c-border)] text-[14px] leading-[1.4] text-[color:var(--c-text)] align-middle [overflow-wrap:anywhere]`;
    const iconBtn = 'w-8 h-8 p-0 inline-flex items-center justify-center border-none rounded-[6px] text-white';
    // pop-up form: two columns (one on a phone)
    const labelClass = 'flex flex-col gap-1.5 text-[13px] font-semibold text-[color:var(--c-text-2)]';
    const fieldClass = 'block w-full h-9.5 py-0 px-2.5 m-0 box-border border border-[color:var(--c-border-strong)] rounded-[6px] text-[14px] font-[inherit] font-normal text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none';
    const hintClass = 'text-[12px] font-normal text-[color:var(--c-muted)] m-0';
    const full = 'col-span-2 max-[560px]:col-span-1';
    const checkClass = 'flex items-center gap-2 text-[14px] text-[color:var(--c-text)] cursor-pointer';

    return (
        <div className={pageClass(isCollapsed)}>
            <h2 className="mb-5">Device Profile</h2>

            <div className="bg-[color:var(--c-surface)] p-5 rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)]">
                <div className="flex justify-between items-center gap-3 mb-3 flex-wrap">
                    <h3 className="m-0 text-[color:var(--c-text-2)]">Device Profile List</h3>
                    <div className="flex items-center gap-3 flex-wrap">
                        <input
                            className="block h-9.5 py-0 px-2.5 m-0 box-border border border-[color:var(--c-border-strong)] rounded-[6px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none w-[280px] max-w-full max-[480px]:w-full"
                            placeholder="Search by name or region"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                        />
                        <button
                            type="button"
                            onClick={loadProfiles}
                            disabled={loading}
                            className={`h-9.5 py-0 px-4.5 bg-[color:var(--c-surface)] text-[color:var(--c-accent2)] border border-[color:var(--c-accent2)] rounded-[6px] text-[14px] ${loading ? 'cursor-default' : 'cursor-pointer'}`}
                        >{loading ? 'Loading...' : 'Refresh'}</button>
                    </div>
                </div>

                <div className="border border-[color:var(--c-border)] rounded-[8px] overflow-x-auto [-webkit-overflow-scrolling:touch]">
                    <table className="w-full border-collapse table-fixed min-w-[900px]">
                        <colgroup>
                            {COLUMNS.map((c) => (<col key={c.key} style={{ width: c.width }} />))}
                        </colgroup>
                        <thead>
                            <tr>
                                {COLUMNS.map((c) => (<th key={c.key} className={thClass(c.key)}>{c.label}</th>))}
                            </tr>
                        </thead>
                        <tbody className="[&>tr:last-child>td]:border-b-0">
                            {shown.length === 0 && (
                                <tr>
                                    <td colSpan={COLUMNS.length} className="text-[14px] align-middle text-center text-[color:var(--c-muted)] py-6 px-3">
                                        {loading ? 'Loading...' : (profiles.length === 0 ? 'No device profiles yet - click "Device Profile" below to add your first one' : 'No device profile matches your search')}
                                    </td>
                                </tr>
                            )}

                            {shown.map((p, i) => (
                                <tr key={p.id} className={i % 2 === 0 ? 'bg-[color:var(--c-surface)]' : 'bg-[color:var(--c-surface-2)]'}>
                                    <td className={`${tdClass('name')} font-semibold`}>{p.name}</td>
                                    <td className={tdClass('region')}>{p.region || '-'}</td>
                                    <td className={tdClass('macVersion')}>{labelOf(MAC_VERSIONS, p.macVersion)}</td>
                                    <td className={tdClass('regParams')}>{labelOf(REG_PARAMS, p.regParamsRevision)}</td>
                                    <td className={tdClass('otaa')}><span className={`inline-block py-0.5 px-2.5 rounded-[999px] text-[12px] font-semibold ${p.supportsOtaa ? 'bg-[color:color-mix(in_srgb,var(--c-success)_14%,var(--c-surface))] text-[color:var(--c-success)]' : 'bg-[color:var(--c-surface-2)] text-[color:var(--c-muted)]'}`}>{p.supportsOtaa ? 'Yes' : 'No'}</span></td>
                                    <td className={tdClass('classes')}>{classesOf(p)}</td>
                                    <td className={tdClass('created')}>{formatTime(p.createdAt)}</td>
                                    <td className={tdClass('actions')}>
                                        <div className="flex items-center justify-center gap-2">
                                            <button type="button" onClick={() => handleEdit(p)} disabled={busyId === p.id} className={`${iconBtn} bg-[#f39c12] ${busyId === p.id ? 'cursor-not-allowed opacity-[0.45]' : 'cursor-pointer'}`} title="Edit device profile" aria-label={`Edit ${p.name}`}><EditIcon /></button>
                                            <button type="button" onClick={() => handleDelete(p)} disabled={busyId === p.id} className={`${iconBtn} bg-[#e74c3c] ${busyId === p.id ? 'cursor-not-allowed opacity-[0.45]' : 'cursor-pointer'}`} title="Delete device profile" aria-label={`Delete ${p.name}`}><TrashIcon /></button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {/* small outlined button in the centre: opens the pop-up window to add a device profile; green when the mouse is over it */}
                <div className="flex justify-center mt-4">
                    <button
                        type="button"
                        onClick={openCreate}
                        title="Add a device profile"
                        className="inline-flex items-center justify-center gap-1.5 w-[160px] h-9 p-0 rounded-[4px] [border:2px_solid_#f39c12] bg-[color:var(--c-surface)] text-[#f39c12] text-[13px] font-semibold font-[inherit] cursor-pointer [transition:background-color_0.15s,_border-color_0.15s,_color_0.15s] hover:bg-[#27ae60] hover:border-[#27ae60] hover:text-white"
                    >
                        <PlusIcon size={15} />
                        Device Profile
                    </button>
                </div>

                <p className="text-[12px] text-[color:var(--c-muted)] mt-3 mx-0 mb-0">{profiles.length} device profile{profiles.length === 1 ? '' : 's'} in ChirpStack</p>
            </div>

            {showForm && (
                <Modal
                    title={isEdit ? 'Edit device profile' : 'Add device profile'}
                    subtitle={isEdit ? 'Changes are saved to ChirpStack' : 'It is created in ChirpStack'}
                    onClose={closeForm}
                    maxWidth="680px"
                >
                    <form onSubmit={handleSubmit} className="grid grid-cols-2 max-[560px]:grid-cols-1 gap-4">
                        <label className={`${labelClass} ${full}`}>
                            Name *
                            <input className={fieldClass} value={form.name} onChange={(e) => setField('name', e.target.value)} placeholder="e.g. Sensor node IN865" maxLength={100} required autoFocus />
                        </label>
                        <label className={`${labelClass} ${full}`}>
                            Description
                            <input className={fieldClass} value={form.description} onChange={(e) => setField('description', e.target.value)} placeholder="Optional" />
                        </label>

                        <label className={labelClass}>
                            Region *
                            <select className={fieldClass} value={form.region} onChange={(e) => setField('region', e.target.value)}>
                                {REGIONS.map(r => <option key={r} value={r}>{r}</option>)}
                            </select>
                        </label>
                        <label className={labelClass}>
                            MAC version *
                            <select className={fieldClass} value={form.macVersion} onChange={(e) => setField('macVersion', e.target.value)}>
                                {MAC_VERSIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                        </label>

                        <label className={labelClass}>
                            Regional parameters revision *
                            <select className={fieldClass} value={form.regParamsRevision} onChange={(e) => setField('regParamsRevision', e.target.value)}>
                                {REG_PARAMS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                        </label>
                        <label className={labelClass}>
                            Expected uplink interval (seconds) *
                            <input className={fieldClass} type="number" min="1" value={form.uplinkInterval} onChange={(e) => setField('uplinkInterval', e.target.value)} />
                        </label>

                        <label className={`${labelClass} ${full}`}>
                            Device-status request frequency (per day)
                            <input className={fieldClass} type="number" min="0" value={form.deviceStatusReqInterval} onChange={(e) => setField('deviceStatusReqInterval', e.target.value)} />
                            <span className={hintClass}>How often ChirpStack asks the device for its battery and margin. 0 = never.</span>
                        </label>

                        <div className={`${full} grid grid-cols-2 max-[560px]:grid-cols-1 gap-x-4 gap-y-2.5`}>
                            <label className={checkClass}>
                                <input type="checkbox" checked={form.supportsOtaa} onChange={(e) => setField('supportsOtaa', e.target.checked)} />
                                Device supports OTAA
                            </label>
                            <label className={checkClass}>
                                <input type="checkbox" checked={form.flushQueueOnActivate} onChange={(e) => setField('flushQueueOnActivate', e.target.checked)} />
                                Flush queue on device activation
                            </label>
                            <label className={checkClass}>
                                <input type="checkbox" checked={form.supportsClassB} onChange={(e) => setField('supportsClassB', e.target.checked)} />
                                Device supports Class-B
                            </label>
                            <label className={checkClass}>
                                <input type="checkbox" checked={form.supportsClassC} onChange={(e) => setField('supportsClassC', e.target.checked)} />
                                Device supports Class-C
                            </label>
                        </div>

                        {form.supportsClassC && (
                            <label className={`${labelClass} ${full}`}>
                                Class-C confirmed downlink timeout (seconds) *
                                <input className={fieldClass} type="number" min="1" value={form.classCTimeout} onChange={(e) => setField('classCTimeout', e.target.value)} />
                            </label>
                        )}

                        <label className={`${labelClass} ${full}`}>
                            Payload codec
                            <select className={fieldClass} value={form.payloadCodecRuntime} onChange={(e) => setField('payloadCodecRuntime', e.target.value)}>
                                {CODECS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                        </label>

                        {form.payloadCodecRuntime === 'JS' && (
                            <label className={`${labelClass} ${full}`}>
                                Codec script
                                <textarea
                                    className={`${fieldClass} h-auto py-2.5 min-h-[160px] [font-family:monospace]`}
                                    value={form.payloadCodecScript}
                                    onChange={(e) => setField('payloadCodecScript', e.target.value)}
                                    placeholder="function decodeUplink(input) { ... }"
                                    spellCheck={false}
                                />
                            </label>
                        )}

                        <div className={`${full} flex justify-end gap-3 mt-1.5 max-[420px]:flex-col-reverse max-[420px]:[&>button]:w-full`}>
                            <button type="button" onClick={closeForm} disabled={saving} className={`${MODAL_BTN} ${MODAL_BTN_CANCEL}`}>Cancel</button>
                            <button type="submit" disabled={saving} className={`${MODAL_BTN} ${MODAL_BTN_PRIMARY} ${saving ? 'opacity-[0.6]' : ''}`}>{saving ? 'Saving...' : (isEdit ? 'Save' : 'Create')}</button>
                        </div>
                    </form>
                </Modal>
            )}
        </div>
    );
}
