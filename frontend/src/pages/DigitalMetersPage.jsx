import { useEffect, useRef, useState } from 'react';
import { toast } from '../utils/toast';
import { confirmDialog } from '../utils/confirm';
import { asList } from '../utils/ids';
import Modal from '../components/common/Modal';
import { MODAL_BTN, MODAL_BTN_CANCEL, MODAL_BTN_DANGER, MODAL_BTN_PRIMARY } from '../components/common/modalClasses';
import { pageClass } from '../utils/layout';

// Digital Meters Page (admin) - the list of meters. The "New Meter" button and the pencil icon of a row open the same
// pop-up window (add / edit); the table itself is never edited in place. API: /api/digital-meters.
const METER_TYPES = ['Electricity', 'Water', 'Gas', 'Other'];
const EMPTY_FORM = { meterName: '', meterId: '', meterType: 'Electricity', status: 'active', location: '', notes: '' };

const iconProps = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const PlusIcon = () => (<svg {...iconProps}><path d="M12 5v14" /><path d="M5 12h14" /></svg>);
const EditIcon = () => (<svg {...iconProps}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>);
const TrashIcon = () => (<svg {...iconProps}><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /></svg>);
const SearchIcon = () => (<svg {...iconProps}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>);
const MeterIcon = () => (<svg {...iconProps} width={20} height={20}><circle cx="12" cy="12" r="9.5" /><path d="M7.5 15.5a5.5 5.5 0 0 1 9 0" /><path d="M12 12.5l3-3.5" /></svg>);
const InfoIcon = () => (<svg {...iconProps} width={22} height={22} strokeWidth={1.8}><circle cx="12" cy="12" r="9.5" /><path d="M12 11v5" /><path d="M12 7.5v.01" /></svg>);

// Column widths of the table (fixed layout, they add up to 100%, so the headers and the cells always line up)
const COLUMNS = [
    { key: 'meterName', label: 'Meter Name', width: '22%', align: 'left' },
    { key: 'meterId', label: 'Meter ID', width: '18%', align: 'left' },
    { key: 'meterType', label: 'Type', width: '12%', align: 'left' },
    { key: 'location', label: 'Location', width: '22%', align: 'left' },
    { key: 'status', label: 'Status', width: '12%', align: 'left' },
    { key: 'actions', label: 'Actions', width: '14%', align: 'right' },
];

const StatusBadge = ({ status }) => {
    const active = status === 'active';
    return (
        <span className={`inline-flex items-center gap-1.5 py-[3px] px-2.5 rounded-[999px] text-[12px] font-bold ${active ? 'text-[color:var(--c-success)] bg-[color:color-mix(in_srgb,var(--c-success)_14%,transparent)]' : 'text-[color:var(--c-muted)] bg-[color:var(--c-surface-2)]'}`}>
            <span className={`w-[7px] h-[7px] rounded-full ${active ? 'bg-[color:var(--c-success)]' : 'bg-[color:var(--c-muted)]'}`} aria-hidden="true" />
            {active ? 'Active' : 'Inactive'}
        </span>
    );
};

export default function DigitalMetersPage({ isCollapsed }) {
    const [meters, setMeters] = useState([]);
    const [loading, setLoading] = useState(true);
    const [showForm, setShowForm] = useState(false);     // the add / edit pop-up window is open
    const [editingId, setEditingId] = useState(null);    // null = adding a new meter, otherwise the one being edited
    const [form, setForm] = useState(EMPTY_FORM);
    const [saving, setSaving] = useState(false);
    const [fieldError, setFieldError] = useState({});    // { meterName?, meterId? } the server refused as already used
    const [viewingId, setViewingId] = useState(null);    // the meter open in the details window
    const [search, setSearch] = useState('');
    const alive = useRef(true);
    useEffect(() => () => { alive.current = false; }, []);

    const fetchMeters = async () => {
        try {
            const response = await fetch('/api/digital-meters', { cache: 'no-store' });
            const data = await response.json().catch(() => []);
            if (alive.current) setMeters(response.ok ? asList(data) : []);
            if (!response.ok) toast.error((data && data.error) || 'Failed to load meters');
        } catch (error) {
            console.error('Error fetching meters:', error);
            toast.error('Failed to connect to server');
        } finally {
            if (alive.current) setLoading(false);
        }
    };
    useEffect(() => { fetchMeters(); }, []);

    const isEdit = editingId !== null;
    const setField = (field) => (e) => {
        setFieldError((er) => ({ ...er, [field]: undefined }));
        setForm((prev) => ({ ...prev, [field]: e.target.value }));
    };

    const openCreate = () => {
        setEditingId(null);
        setForm(EMPTY_FORM);
        setFieldError({});
        setShowForm(true);
    };

    const startEdit = (meter) => {
        setForm({
            meterName: meter.meterName || '',
            meterId: meter.meterId || '',
            meterType: METER_TYPES.includes(meter.meterType) ? meter.meterType : 'Other',
            status: meter.status === 'inactive' ? 'inactive' : 'active',
            location: meter.location || '',
            notes: meter.notes || '',
        });
        setEditingId(meter._id);
        setFieldError({});
        setShowForm(true);
    };

    const closeForm = () => {
        if (saving) return;
        setShowForm(false);
        setEditingId(null);
        setForm(EMPTY_FORM);
    };

    // Submit of the pop-up window: creates the meter, or saves the changes of the edited one
    const saveMeter = async (e) => {
        e.preventDefault();
        if (saving) return;
        if (!form.meterName.trim()) { toast.warning('Enter the meter name'); return; }
        if (!form.meterId.trim()) { toast.warning('Enter the meter ID'); return; }
        setSaving(true);
        try {
            const response = await fetch(isEdit ? `/api/digital-meters/${editingId}` : '/api/digital-meters', {
                method: isEdit ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...form, meterName: form.meterName.trim(), meterId: form.meterId.trim(), location: form.location.trim(), notes: form.notes.trim() }),
            });
            const result = await response.json().catch(() => ({}));
            if (response.ok) {
                toast.success(isEdit ? 'Meter updated successfully!' : 'Meter created successfully!');
                await fetchMeters();
                setShowForm(false);
                setEditingId(null);
                setForm(EMPTY_FORM);
            } else if (response.status === 409 && result.field) {
                setFieldError({ [result.field]: result.error });   // shown under the field
            } else {
                toast.error(result.error || 'Failed to save meter');
            }
        } catch (error) {
            console.error('Error saving meter:', error);
            toast.error('Failed to connect to server');
        } finally {
            if (alive.current) setSaving(false);
        }
    };

    const handleDelete = async (meter) => {
        const ok = await confirmDialog({
            title: 'Delete meter?',
            message: `"${meter.meterName}" will be removed from the dashboard.`,
            confirmText: 'Delete',
        });
        if (!ok) return false;
        try {
            const response = await fetch(`/api/digital-meters/${meter._id}`, { method: 'DELETE' });
            const result = await response.json().catch(() => ({}));
            if (response.ok) toast.success('Meter deleted successfully!');
            else toast.error(result.error || 'Failed to delete meter');
            fetchMeters();
            return response.ok;
        } catch (error) {
            console.error('Error deleting meter:', error);
            toast.error('Failed to connect to server');
            return false;
        }
    };

    const viewed = viewingId ? meters.find((m) => m._id === viewingId) || null : null;
    const when = (v) => {
        const d = v ? new Date(v) : null;
        return d && !Number.isNaN(d.getTime()) ? d.toLocaleString() : '-';
    };

    // ── list shown (search) and the numbers of the cards ──
    const term = search.trim().toLowerCase();
    const shown = term
        ? meters.filter((m) => [m.meterName, m.meterId, m.meterType, m.location, m.status].some((v) => String(v || '').toLowerCase().includes(term)))
        : meters;
    const activeCount = meters.filter((m) => m.status === 'active').length;

    // ── styles ──
    const alignClass = (key) => (COLUMNS.find((c) => c.key === key).align === 'right' ? 'text-right' : 'text-left');
    const thClass = (key) => `h-[40px] py-0 pl-4 ${key === 'actions' ? 'pr-[24px]' : 'pr-4'} ${alignClass(key)} bg-[color:var(--c-surface-2)] text-[color:var(--c-text-2)] text-[12px] font-bold uppercase tracking-[0.06em] border-b border-b-[color:var(--c-border)]`;
    const tdClass = (key) => `h-[52px] py-0 pl-4 ${key === 'actions' ? 'pr-[16px]' : 'pr-4'} ${alignClass(key)} border-b border-b-[color:var(--c-border)] text-[14px] leading-[1.4] text-[color:var(--c-text-2)] align-middle [overflow-wrap:anywhere]`;
    const fieldClass = 'block w-full h-9.5 py-0 px-2.5 m-0 box-border border border-[color:var(--c-border-strong)] rounded-[6px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none focus:border-[color:var(--c-accent)]';
    const fieldErrorClass = fieldClass.replace('border-[color:var(--c-border-strong)]', 'border-[color:var(--c-danger)]');
    const labelClass = 'flex flex-col gap-1.5 text-[13px] font-semibold text-[color:var(--c-text-2)]';
    const ghostBtn = 'w-8 h-8 p-0 inline-flex items-center justify-center border-none rounded-[6px] bg-transparent text-[color:var(--c-muted)] opacity-80 cursor-pointer [transition:background-color_0.15s,_color_0.15s,_opacity_0.15s] hover:opacity-100 hover:bg-[color:var(--c-surface-2)]';
    const CARD_BOX = 'relative overflow-hidden box-border h-[72px] min-w-0 flex items-center justify-between gap-3 px-5 rounded-[10px] bg-[color:var(--c-surface)] border border-[color:var(--c-border)] [box-shadow:0_1px_3px_rgba(15,23,42,0.1)]';
    const TILE = 'relative shrink-0 w-[40px] h-[40px] inline-flex items-center justify-center rounded-[10px] border';
    const CARD_LABEL = 'relative m-0 text-[11px] leading-4 font-bold uppercase tracking-[0.06em] text-[color:var(--c-muted)]';
    const CARD_VALUE = 'relative m-0 text-[24px] leading-6 font-bold text-[color:var(--c-text)]';

    return (
        <div className={pageClass(isCollapsed)}>
            <div className="flex items-start justify-between gap-4 flex-wrap mb-4">
                <div className="min-w-0">
                    <h2 className="m-0 mb-1.5">Digital Meters</h2>
                    <p className="text-[12px] m-0 text-[color:var(--c-muted)]">
                        Add the digital meters of your plants. The meter name and the meter ID (serial number) must each be unique.
                    </p>
                </div>
            </div>

            {/* the three cards: numbers of the list and a tip */}
            <div className="grid grid-cols-3 gap-4 mb-4 w-full max-[700px]:grid-cols-1">
                <div className={CARD_BOX}>
                    <div className={`${TILE} text-[color:var(--c-accent2)] bg-[color:color-mix(in_srgb,var(--c-accent2)_11%,transparent)] border-[color:color-mix(in_srgb,var(--c-accent2)_26%,transparent)]`}><MeterIcon /></div>
                    <p className={`${CARD_LABEL} flex-1 min-w-0`}>Total Meters</p>
                    <p className={`${CARD_VALUE} shrink-0`}>{meters.length}</p>
                </div>
                <div className={CARD_BOX}>
                    <div className={`${TILE} text-[color:var(--c-success)] bg-[color:color-mix(in_srgb,var(--c-success)_11%,transparent)] border-[color:color-mix(in_srgb,var(--c-success)_26%,transparent)]`}><MeterIcon /></div>
                    <p className={`${CARD_LABEL} flex-1 min-w-0`}>Active Meters</p>
                    <p className={`${CARD_VALUE} shrink-0`}>{activeCount}</p>
                </div>
                <div className="box-border h-[72px] min-w-0 flex items-center justify-between gap-3 px-5 rounded-[10px] bg-[color:var(--c-surface)] border border-[color:var(--c-border)]">
                    <div className="min-w-0">
                        <p className="m-0 mb-0.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[color:var(--c-muted)] opacity-80">Tip</p>
                        <p className="m-0 text-[12px] leading-[1.35] font-medium text-[color:var(--c-muted)]">Click a meter row to view full details</p>
                    </div>
                    <span className="shrink-0 text-[color:var(--c-border-strong)]"><InfoIcon /></span>
                </div>
            </div>

            <div className="bg-[color:var(--c-surface)] border border-[color:var(--c-border)] overflow-hidden">
                <div className="flex items-center justify-between gap-3 flex-wrap p-3">
                    <div className="relative w-full max-w-[300px]">
                        <span className="absolute left-[10px] top-1/2 -translate-y-1/2 text-[color:var(--c-muted)] opacity-80 pointer-events-none"><SearchIcon /></span>
                        <input
                            type="search"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search meters..."
                            aria-label="Search meters"
                            className="block w-full h-9 py-0 pr-3 pl-[34px] m-0 box-border border border-[color:var(--c-border)] rounded-[6px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none focus:border-[color:var(--c-accent)]"
                        />
                    </div>
                    <button
                        type="button"
                        onClick={openCreate}
                        title="Add a meter"
                        className="ml-auto inline-flex items-center justify-center gap-1.5 h-9 py-0 px-4 border-none rounded-[6px] bg-[color:var(--c-accent)] text-[color:var(--c-on-accent)] text-[14px] font-semibold font-[inherit] cursor-pointer [transition:background-color_0.15s] hover:bg-[color:var(--c-accent-hover)] focus-visible:[outline:2px_solid_var(--c-accent)] focus-visible:[outline-offset:2px]"
                    >
                        <PlusIcon />
                        New Meter
                    </button>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full min-w-[760px] border-collapse table-fixed">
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
                                    <td colSpan={COLUMNS.length} className="text-[13px] align-middle text-center text-[color:var(--c-muted)] py-6 px-3">
                                        {loading
                                            ? 'Loading meters...'
                                            : meters.length === 0
                                                ? 'No meters yet - click "New Meter" to add your first one'
                                                : 'No meter matches your search'}
                                    </td>
                                </tr>
                            )}

                            {shown.map((meter) => (
                                <tr
                                    key={meter._id}
                                    tabIndex={0}
                                    onClick={() => setViewingId(meter._id)}
                                    onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setViewingId(meter._id); } }}
                                    title="Click to view details"
                                    className="cursor-pointer [transition:background-color_0.12s] hover:bg-[color:var(--c-surface-2)] focus-visible:[outline:2px_solid_var(--c-accent)] focus-visible:[outline-offset:-2px]"
                                >
                                    <td className={`${tdClass('meterName')} font-semibold text-[color:var(--c-text)]`}>{meter.meterName}</td>
                                    <td className={`${tdClass('meterId')} text-[13px] font-mono`}>{meter.meterId}</td>
                                    <td className={tdClass('meterType')}>{meter.meterType}</td>
                                    <td className={tdClass('location')}>{meter.location || '-'}</td>
                                    <td className={tdClass('status')}><StatusBadge status={meter.status} /></td>
                                    <td className={tdClass('actions')}>
                                        <div className="flex items-center justify-end gap-2">
                                            <button type="button" className={`${ghostBtn} hover:text-[color:var(--c-accent)]`} onClick={(e) => { e.stopPropagation(); startEdit(meter); }} title="Edit meter" aria-label={`Edit ${meter.meterName}`}><EditIcon /></button>
                                            <button type="button" className={`${ghostBtn} hover:text-[color:var(--c-danger)]`} onClick={(e) => { e.stopPropagation(); handleDelete(meter); }} title="Delete meter" aria-label={`Delete ${meter.meterName}`}><TrashIcon /></button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            {viewed && !showForm && (
                <Modal title={viewed.meterName} subtitle="Meter details" onClose={() => setViewingId(null)} maxWidth="560px">
                    <dl className="grid grid-cols-2 max-[480px]:grid-cols-1 gap-x-6 gap-y-5 m-0">
                        {[
                            ['Meter Name', viewed.meterName],
                            ['Meter ID', viewed.meterId],
                            ['Type', viewed.meterType],
                            ['Status', viewed.status === 'active' ? 'Active' : 'Inactive'],
                            ['Location', viewed.location || '-'],
                            ['Created', when(viewed.createdAt)],
                            ['Last Updated', when(viewed.updatedAt)],
                        ].map(([label, value]) => (
                            <div key={label} className="min-w-0">
                                <dt className="text-[12px] font-bold uppercase tracking-[0.06em] text-[color:var(--c-muted)] mb-1">{label}</dt>
                                <dd className="m-0 text-[15px] text-[color:var(--c-text)] [overflow-wrap:anywhere]">{value}</dd>
                            </div>
                        ))}
                        <div className="col-span-2 max-[480px]:col-span-1 min-w-0">
                            <dt className="text-[12px] font-bold uppercase tracking-[0.06em] text-[color:var(--c-muted)] mb-1">Notes</dt>
                            <dd className="m-0 text-[15px] text-[color:var(--c-text)] whitespace-pre-wrap [overflow-wrap:anywhere]">{viewed.notes || '-'}</dd>
                        </div>
                    </dl>
                    <div className="flex justify-end gap-3 mt-6 max-[420px]:flex-col-reverse max-[420px]:[&>button]:w-full">
                        <button type="button" onClick={() => setViewingId(null)} className={`${MODAL_BTN} ${MODAL_BTN_CANCEL}`}>Close</button>
                        <button type="button" onClick={async () => { if (await handleDelete(viewed)) setViewingId(null); }} className={`${MODAL_BTN} ${MODAL_BTN_DANGER}`}>Delete</button>
                        <button type="button" onClick={() => { const m = viewed; setViewingId(null); startEdit(m); }} className={`${MODAL_BTN} ${MODAL_BTN_PRIMARY}`}>Edit</button>
                    </div>
                </Modal>
            )}

            {showForm && (
                <Modal
                    title={isEdit ? 'Edit meter' : 'Add meter'}
                    subtitle="Enter the details of the digital meter"
                    onClose={closeForm}
                    maxWidth="560px"
                >
                    <form onSubmit={saveMeter} className="grid grid-cols-2 max-[480px]:grid-cols-1 gap-4">
                        <label className={labelClass}>
                            Meter Name
                            <input className={fieldError.meterName ? fieldErrorClass : fieldClass} type="text" placeholder="e.g. Main Incomer" required autoFocus maxLength={100} value={form.meterName} onChange={setField('meterName')} aria-invalid={!!fieldError.meterName} />
                            {fieldError.meterName && <span role="alert" className="text-[12px] font-semibold text-[color:var(--c-danger)]">{fieldError.meterName}</span>}
                        </label>
                        <label className={labelClass}>
                            Meter ID (Serial Number)
                            <input className={fieldError.meterId ? fieldErrorClass : fieldClass} type="text" placeholder="e.g. EM-001" required maxLength={50} value={form.meterId} onChange={setField('meterId')} aria-invalid={!!fieldError.meterId} />
                            {fieldError.meterId && <span role="alert" className="text-[12px] font-semibold text-[color:var(--c-danger)]">{fieldError.meterId}</span>}
                        </label>
                        <label className={labelClass}>
                            Type
                            <select className={fieldClass} value={form.meterType} onChange={setField('meterType')}>
                                {METER_TYPES.map((t) => (<option key={t} value={t}>{t}</option>))}
                            </select>
                        </label>
                        <label className={labelClass}>
                            Status
                            <select className={fieldClass} value={form.status} onChange={setField('status')}>
                                <option value="active">Active</option>
                                <option value="inactive">Inactive</option>
                            </select>
                        </label>
                        <label className={`${labelClass} col-span-2 max-[480px]:col-span-1`}>
                            Location
                            <input className={fieldClass} type="text" placeholder="e.g. Plant 1, Panel 3" maxLength={200} value={form.location} onChange={setField('location')} />
                        </label>
                        <label className={`${labelClass} col-span-2 max-[480px]:col-span-1`}>
                            Notes
                            <textarea className={`${fieldClass} h-auto py-2 min-h-[72px] resize-y`} rows={3} maxLength={500} placeholder="Optional" value={form.notes} onChange={setField('notes')} />
                        </label>
                        <div className="col-span-2 max-[480px]:col-span-1 flex justify-end gap-3 mt-1.5 max-[420px]:flex-col-reverse max-[420px]:[&>button]:w-full">
                            <button type="button" onClick={closeForm} disabled={saving} className={`${MODAL_BTN} ${MODAL_BTN_CANCEL}`}>Cancel</button>
                            <button type="submit" disabled={saving} className={`${MODAL_BTN} ${MODAL_BTN_PRIMARY} ${saving ? 'opacity-[0.6] cursor-not-allowed' : ''}`}>{saving ? 'Saving...' : (isEdit ? 'Save' : 'Create')}</button>
                        </div>
                    </form>
                </Modal>
            )}
        </div>
    );
}
