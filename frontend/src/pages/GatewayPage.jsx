import { useEffect, useState } from 'react';
import useChirpstackStatus from '../hooks/useChirpstackStatus';
import { chirpstackNote } from '../utils/chirpstack';
import { toast } from '../utils/toast';
import { confirmDialog } from '../utils/confirm';
import { REGIONS } from '../utils/regions';
import { asList } from '../utils/ids';
import Modal from '../components/common/Modal';
import { MODAL_BTN, MODAL_BTN_CANCEL, MODAL_BTN_PRIMARY } from '../components/common/modalClasses';
import { pageClass } from '../utils/layout';

const EMPTY_GATEWAY = { gatewayName: '', gatewayEui: '', destinationIp: '', port: '', mode: 'local', regionId: '' };

const iconProps = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const PlusIcon = ({ size = 18 }) => (<svg {...iconProps} width={size} height={size}><path d="M12 5v14" /><path d="M5 12h14" /></svg>);
const EditIcon = () => (<svg {...iconProps}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>);
const TrashIcon = () => (<svg {...iconProps}><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /></svg>);

// Column widths of the table (fixed layout, they add up to 100%, so the headers and the cells always line up); Actions is centred
const COLUMNS = [
    { key: 'gatewayName', label: 'Gateway Name', width: '18%', align: 'left' },
    { key: 'gatewayEui', label: 'Gateway EUI', width: '22%', align: 'left' },
    { key: 'destinationIp', label: 'Destination IP', width: '16%', align: 'left' },
    { key: 'port', label: 'Port', width: '8%', align: 'left' },
    { key: 'mode', label: 'Mode', width: '10%', align: 'left' },
    { key: 'regionId', label: 'Region ID', width: '14%', align: 'left' },
    { key: 'actions', label: 'Actions', width: '12%', align: 'center' },
];

// Gateway Page Component - the gateway list. The small "+ Gateway" button under the table and the pencil icon of a row
// both open the same pop-up window (add / edit); the table itself is never edited in place.
export default function GatewayPage({ isCollapsed }) {
    const chirpstack = useChirpstackStatus();
    const [gateways, setGateways] = useState([]);
    const [showForm, setShowForm] = useState(false);   // the add / edit pop-up window is open
    const [editingId, setEditingId] = useState(null);  // null = adding a new gateway, otherwise the one being edited
    const [form, setForm] = useState(EMPTY_GATEWAY);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        fetchGateways();
    }, []);

    const fetchGateways = async () => {
        try {
            const response = await fetch('/api/gateways');
            const data = await response.json();
            setGateways(response.ok ? asList(data) : []);
        } catch (error) {
            console.error('Error fetching gateways:', error);
        }
    };

    const isEdit = editingId !== null;
    const setField = (field) => (e) => setForm((prev) => ({ ...prev, [field]: e.target.value }));

    const openCreate = () => {
        setEditingId(null);
        setForm(EMPTY_GATEWAY);
        setShowForm(true);
    };

    const startEdit = (gateway) => {
        setForm({
            gatewayName: gateway.gatewayName || '',
            gatewayEui: gateway.gatewayEui || '',
            destinationIp: gateway.destinationIp || '',
            port: gateway.port ?? '',
            mode: gateway.mode || 'local',
            regionId: (gateway.regionId || '').toUpperCase(),
        });
        setEditingId(gateway._id);
        setShowForm(true);
    };

    const closeForm = () => {
        if (saving) return;
        setShowForm(false);
        setEditingId(null);
        setForm(EMPTY_GATEWAY);
    };

    // Submit of the pop-up window: creates the gateway, or saves the changes of the edited one
    const saveGateway = async (e) => {
        e.preventDefault();
        if (saving) return;
        setSaving(true);
        try {
            const response = await fetch(isEdit ? `/api/gateways/${editingId}` : '/api/gateways', {
                method: isEdit ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(form),
            });
            const result = await response.json().catch(() => ({}));
            if (response.ok) {
                toast.success((isEdit ? 'Gateway updated successfully!' : 'Gateway created successfully!') + chirpstackNote(result.chirpstack));
                await fetchGateways();
                setShowForm(false);
                setEditingId(null);
                setForm(EMPTY_GATEWAY);
            } else {
                toast.error(result.error || 'Failed to save gateway');
            }
        } catch (error) {
            console.error('Error saving gateway:', error);
            toast.error('Failed to connect to server');
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id) => {
        const ok = await confirmDialog({
            title: 'Delete gateway?',
            message: 'This gateway will be removed from ChirpStack and from the dashboard. If ChirpStack cannot remove it, it is kept in both.',
            confirmText: 'Delete',
        });
        if (!ok) return;

        try {
            const response = await fetch(`/api/gateways/${id}`, { method: 'DELETE' });
            const result = await response.json().catch(() => ({}));
            if (response.ok) {
                toast.success('Gateway deleted successfully!' + (result.nodesUnlinked ? `\n${result.nodesUnlinked} device(s) no longer have a gateway.` : '') + chirpstackNote(result.chirpstack));
            } else {
                toast.error(result.error || 'Failed to delete gateway');
            }
            fetchGateways();
        } catch (error) {
            console.error('Error deleting gateway:', error);
            toast.error('Failed to connect to server');
        }
    };

    // ── styles ──────────────────────────────────────────
    const alignClass = (key) => (COLUMNS.find((c) => c.key === key).align === 'center' ? 'text-center' : 'text-left');
    const thClass = (key) => `py-2.5 px-3 ${alignClass(key)} bg-[color:var(--c-header)] text-[color:var(--c-on-header)] text-[14px] font-bold border-b-2 border-b-[color:var(--c-header-line)] whitespace-nowrap`;
    const tdClass = (key) => `py-2.5 px-3 ${alignClass(key)} border-b border-b-[color:var(--c-border)] text-[14px] leading-[1.4] text-[color:var(--c-text)] align-middle [overflow-wrap:anywhere]`;
    const fieldClass = 'block w-full h-9.5 py-0 px-2.5 m-0 box-border border border-[color:var(--c-border-strong)] rounded-[6px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none';
    const labelClass = 'flex flex-col gap-1.5 text-[13px] font-semibold text-[color:var(--c-text-2)]';
    const iconBtn = 'w-8 h-8 p-0 inline-flex items-center justify-center border-none rounded-[6px] text-white cursor-pointer';

    return (
        <div className={pageClass(isCollapsed)}>
            <h2 className="mb-5">Gateway Management</h2>

            <div className="bg-[color:var(--c-surface)] rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)] p-5">
                <h3 className="mt-0 mx-0 mb-1.5 text-[color:var(--c-text-2)]">Gateway List</h3>
                <p className={`text-[12px] mt-0 mx-0 mb-3.5 ${chirpstack.enabled ? 'text-[color:var(--c-success)]' : 'text-[color:var(--c-muted)]'}`}>
                    {chirpstack.enabled
                        ? 'ChirpStack sync is ON: adding, editing and deleting a gateway here also does it in ChirpStack. The Region ID is saved there as the gateway tag "region_id".'
                        : 'ChirpStack sync is OFF. Set CHIRPSTACK_API_URL and CHIRPSTACK_API_TOKEN in backend/.env to create gateways in ChirpStack too.'}
                    {chirpstack.error ? ` (${chirpstack.error})` : ''}
                </p>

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
                            {gateways.length === 0 && (
                                <tr>
                                    <td colSpan={COLUMNS.length} className="text-[14px] align-middle text-center text-[color:var(--c-muted)] py-6 px-3">
                                        No gateways yet - click "Gateway" below to add your first one
                                    </td>
                                </tr>
                            )}

                            {gateways.map((gateway, i) => (
                                <tr key={gateway._id} className={i % 2 === 0 ? 'bg-[color:var(--c-surface)]' : 'bg-[color:var(--c-surface-2)]'}>
                                    <td className={`${tdClass('gatewayName')} font-semibold`}>{gateway.gatewayName}</td>
                                    <td className={tdClass('gatewayEui')}>{gateway.gatewayEui}</td>
                                    <td className={tdClass('destinationIp')}>{gateway.destinationIp}</td>
                                    <td className={tdClass('port')}>{gateway.port}</td>
                                    <td className={tdClass('mode')}>{gateway.mode}</td>
                                    <td className={tdClass('regionId')}>{gateway.regionId || '-'}</td>
                                    <td className={tdClass('actions')}>
                                        <div className="flex items-center justify-center gap-2">
                                            <button type="button" className={`${iconBtn} bg-[#f39c12]`} onClick={() => startEdit(gateway)} title="Edit gateway" aria-label={`Edit ${gateway.gatewayName}`}><EditIcon /></button>
                                            <button type="button" className={`${iconBtn} bg-[#e74c3c]`} onClick={() => handleDelete(gateway._id)} title="Delete gateway" aria-label={`Delete ${gateway.gatewayName}`}><TrashIcon /></button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {/* small outlined button in the centre: opens the pop-up window to add a gateway; green when the mouse is over it */}
                <div className="flex justify-center mt-4">
                    <button
                        type="button"
                        onClick={openCreate}
                        title="Add a gateway"
                        className="inline-flex items-center justify-center gap-1.5 w-[160px] h-9 p-0 rounded-[4px] [border:2px_solid_#f39c12] bg-[color:var(--c-surface)] text-[#f39c12] text-[13px] font-semibold font-[inherit] cursor-pointer [transition:background-color_0.15s,_border-color_0.15s,_color_0.15s] hover:bg-[#27ae60] hover:border-[#27ae60] hover:text-white"
                    >
                        <PlusIcon size={15} />
                        Gateway
                    </button>
                </div>
            </div>

            {showForm && (
                <Modal
                    title={isEdit ? 'Edit gateway' : 'Add gateway'}
                    subtitle={chirpstack.enabled ? (isEdit ? 'Changes are saved here and in ChirpStack' : 'It is created here and in ChirpStack') : 'It is saved in the dashboard'}
                    onClose={closeForm}
                    maxWidth="520px"
                >
                    <form onSubmit={saveGateway} className="grid grid-cols-2 max-[560px]:grid-cols-1 gap-4">
                        <label className={`${labelClass} col-span-2 max-[560px]:col-span-1`}>
                            Gateway Name
                            <input className={fieldClass} type="text" placeholder="Gateway name" required autoFocus value={form.gatewayName} onChange={setField('gatewayName')} />
                        </label>
                        <label className={`${labelClass} col-span-2 max-[560px]:col-span-1`}>
                            Gateway EUI
                            <input className={fieldClass} type="text" placeholder="Gateway EUI" required value={form.gatewayEui} onChange={setField('gatewayEui')} />
                        </label>
                        <label className={labelClass}>
                            Destination IP
                            <input className={fieldClass} type="text" placeholder="Destination IP" required value={form.destinationIp} onChange={setField('destinationIp')} />
                        </label>
                        <label className={labelClass}>
                            Port
                            <input className={fieldClass} type="text" placeholder="Port" required value={form.port} onChange={setField('port')} />
                        </label>
                        <label className={labelClass}>
                            Mode
                            <select className={fieldClass} value={form.mode} onChange={setField('mode')}>
                                <option value="local">Local</option>
                                <option value="cloud">Cloud</option>
                            </select>
                        </label>
                        <label className={labelClass}>
                            Region ID
                            <select className={fieldClass} required={!isEdit} value={form.regionId} onChange={setField('regionId')}>
                                <option value="">Select region</option>
                                {REGIONS.map((r) => (<option key={r} value={r}>{r}</option>))}
                            </select>
                        </label>
                        <div className="col-span-2 max-[560px]:col-span-1 flex justify-end gap-3 mt-1.5 max-[420px]:flex-col-reverse max-[420px]:[&>button]:w-full">
                            <button type="button" onClick={closeForm} disabled={saving} className={`${MODAL_BTN} ${MODAL_BTN_CANCEL}`}>Cancel</button>
                            <button type="submit" disabled={saving} className={`${MODAL_BTN} ${MODAL_BTN_PRIMARY} ${saving ? 'opacity-[0.6]' : ''}`}>{saving ? 'Saving...' : (isEdit ? 'Save' : 'Create')}</button>
                        </div>
                    </form>
                </Modal>
            )}
        </div>
    );
}
