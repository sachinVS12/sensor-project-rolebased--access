import { useEffect, useState } from 'react';
import useChirpstackStatus from '../hooks/useChirpstackStatus';
import { chirpstackNote } from '../utils/chirpstack';
import { toast } from '../utils/toast';
import { confirmDialog } from '../utils/confirm';
import { asList, sameId } from '../utils/ids';
import { generateEui, generateAppKey, isEui, isAppKey } from '../utils/keys';
import KeyField from '../components/common/KeyField';
import Modal from '../components/common/Modal';
import ToggleSwitch from '../components/common/ToggleSwitch';
import { MODAL_BTN, MODAL_BTN_CANCEL, MODAL_BTN_PRIMARY } from '../components/common/modalClasses';
import { pageClass } from '../utils/layout';

const EMPTY_FORM = {
    deviceName: '',
    devEui: '',
    joinEui: '',           // Join EUI (EUI64), optional
    applicationId: '',
    mqttTopic: '',
    mode: 'OTAA',
    gatewayId: '',         // ID of the gateway ('' = none)
    deviceProfileId: '',   // ChirpStack device profile ID
    appKey: '',            // ChirpStack only (OTAA)
    isDisabled: false      // the enable / disable switch (ChirpStack "is_disabled")
};

const iconProps = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const PlusIcon = ({ size = 18 }) => (<svg {...iconProps} width={size} height={size}><path d="M12 5v14" /><path d="M5 12h14" /></svg>);
const EditIcon = () => (<svg {...iconProps}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>);
const TrashIcon = () => (<svg {...iconProps}><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /></svg>);

// fixed column widths (they add up to 100%), so the headers and the cells always line up; Actions is centred
const COLUMNS = [
    { key: 'deviceName', label: 'Device Name', width: '15%', align: 'left' },
    { key: 'devEui', label: 'Device EUI', width: '19%', align: 'left' },
    { key: 'application', label: 'Application', width: '15%', align: 'left' },
    { key: 'mode', label: 'Mode', width: '7%', align: 'left' },
    { key: 'gateway', label: 'Gateway', width: '12%', align: 'left' },
    { key: 'profile', label: 'Device Profile', width: '12%', align: 'left' },
    { key: 'status', label: 'Status', width: '9%', align: 'center' },
    { key: 'actions', label: 'Actions', width: '11%', align: 'center' },
];

// Node Creation Page Component - the device list. The small "+ Device" button under the table and the pencil icon
// of a row both open the same pop-up window (add / edit); the table itself is never edited in place.
export default function NodeCreationPage({ isCollapsed, preset = null, onPresetUsed }) {
    const [formData, setFormData] = useState({ ...EMPTY_FORM });
    const chirpstack = useChirpstackStatus();
    const defaultProfileId = chirpstack.defaultDeviceProfileId || (chirpstack.deviceProfiles[0] && chirpstack.deviceProfiles[0].id) || '';
    const [devices, setDevices] = useState([]);
    const [gateways, setGateways] = useState([]);
    const [editingId, setEditingId] = useState(null);   // null = adding a new device, otherwise the one being edited
    const [showForm, setShowForm] = useState(false);    // the add / edit pop-up window is open
    const [saving, setSaving] = useState(false);
    const [switching, setSwitching] = useState(null);   // _id of the device whose switch is being saved
    const [applications, setApplications] = useState([]);   // ChirpStack applications for the Application ID dropdown

    // Load gateways from API on component mount
    useEffect(() => {
        fetchGateways();
    }, []);

    // Load devices from API on component mount
    useEffect(() => {
        fetchDevices();
    }, []);

    // Application ID dropdown: the applications of ChirpStack (when sync is off the field stays a text box)
    useEffect(() => {
        if (!chirpstack.enabled) return;
        fetch('/api/applications')
            .then((r) => (r.ok ? r.json() : []))
            .then((list) => setApplications(Array.isArray(list) ? list : []))
            .catch(() => {});
    }, [chirpstack.enabled]);

    const fetchGateways = async () => {
        try {
            const response = await fetch('/api/gateways');
            const data = await response.json();
            setGateways(response.ok ? asList(data) : []);
        } catch (error) {
            console.error('Error fetching gateways:', error);
        }
    };

    const fetchDevices = async () => {
        try {
            const response = await fetch('/api/nodes');
            const data = await response.json();
            setDevices(response.ok ? asList(data) : []);
        } catch (error) {
            console.error('Error fetching devices:', error);
        }
    };

    const isEdit = editingId !== null;

    // ---- styles ----
    const alignClass = (key) => (COLUMNS.find((c) => c.key === key).align === 'center' ? 'text-center' : 'text-left');
    const thClass = (key) => `py-2.5 px-2 ${alignClass(key)} bg-[color:var(--c-header)] text-[color:var(--c-on-header)] text-[14px] font-bold border-b-2 border-b-[color:var(--c-header-line)]`;
    const tdClass = (key) => `py-2.5 px-2 ${alignClass(key)} border-b border-b-[color:var(--c-border)] text-[14px] leading-[1.4] text-[color:var(--c-text)] align-middle [overflow-wrap:anywhere]`;
    const iconBtn = 'w-8 h-8 p-0 inline-flex items-center justify-center border-none rounded-[6px] text-white cursor-pointer';
    // pop-up form: two columns (one on a phone)
    const labelClass = 'flex flex-col gap-1.5 text-[13px] font-semibold text-[color:var(--c-text-2)]';
    const fieldClass = 'block w-full h-9.5 py-0 px-2.5 m-0 box-border border border-[color:var(--c-border-strong)] rounded-[6px] text-[14px] font-[inherit] font-normal text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none';
    const full = 'col-span-2 max-[560px]:col-span-1';

    // Generate Key: new Join EUI, Application Key (OTAA) and, for a new device, Device EUI.
    // An existing device keeps its Device EUI: it is the device's identity (feed data, downlinks and history follow it).
    const generateKeys = () => {
        setFormData((f) => ({
            ...f,
            devEui: editingId !== null ? f.devEui : generateEui(),
            joinEui: generateEui(),
            appKey: f.mode === 'OTAA' ? generateAppKey() : f.appKey
        }));
        toast.success(formData.mode === 'OTAA' ? 'Generated Device EUI, Join EUI and Application Key' : 'Generated Device EUI and Join EUI (ABP has no Application Key)');
    };

    const openCreate = (applicationId = '') => {
        setEditingId(null);
        setFormData({ ...EMPTY_FORM, applicationId });
        setShowForm(true);
    };

    const closeForm = () => {
        if (saving) return;
        setShowForm(false);
        setEditingId(null);
        setFormData({ ...EMPTY_FORM });
    };

    // Submit of the pop-up window: creates the device, or saves the changes of the edited one
    const handleSubmit = async (e) => {
        e.preventDefault();
        if (saving) return;

        if (!isEui(formData.devEui)) return toast.error('Device EUI must be 16 hex characters (0-9, a-f)');
        if (formData.joinEui.trim() && !isEui(formData.joinEui)) return toast.error('Join EUI must be 16 hex characters (0-9, a-f)');
        if (formData.mode === 'OTAA' && formData.appKey.trim() && !isAppKey(formData.appKey)) return toast.error('Application Key must be 32 hex characters (0-9, a-f)');

        setSaving(true);
        try {
            const response = await fetch(isEdit ? `/api/nodes/${editingId}` : '/api/nodes', {
                method: isEdit ? 'PUT' : 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ ...formData, deviceProfileId: isEdit ? formData.deviceProfileId : (formData.deviceProfileId || defaultProfileId) })
            });

            const result = await response.json().catch(() => ({}));

            if (response.ok) {
                toast.success((isEdit ? 'Device updated successfully!' : 'Device created successfully!') + chirpstackNote(result.chirpstack));
                setShowForm(false);
                setEditingId(null);
                setFormData({ ...EMPTY_FORM });
                fetchDevices();
            } else {
                toast.error(result.error || `Failed to ${isEdit ? 'update' : 'create'} device`);
            }
        } catch (error) {
            console.error('Error saving device:', error);
            toast.error('Failed to connect to server');
        } finally {
            setSaving(false);
        }
    };

    const handleChange = (e) => {
        setFormData({
            ...formData,
            [e.target.name]: e.target.value
        });
    };

    const handleEdit = (device) => {
        setFormData({
            deviceName: device.deviceName,
            devEui: device.devEui,
            joinEui: device.joinEui || '',
            applicationId: device.applicationId,
            mqttTopic: device.mqttTopic,
            mode: device.mode,
            gatewayId: device.gatewayId || '',
            deviceProfileId: device.deviceProfileId || '',
            appKey: '',
            isDisabled: !!device.isDisabled
        });
        setEditingId(device._id);
        setShowForm(true);
    };

    // Opened from the Applications pop-up of the Topology page (eye of a Group box): "+" = new device with that application chosen, a device = edit that device
    useEffect(() => {
        if (!preset) return;
        if (preset.device) {
            handleEdit(preset.device);
        } else {
            openCreate(preset.applicationId || '');
        }
        if (onPresetUsed) onPresetUsed();
    }, [preset]);

    // The switch of a table row: ChirpStack and the dashboard change together (the server does ChirpStack first and refuses the change if it fails)
    const toggleDevice = async (device, enable) => {
        if (switching) return;
        setSwitching(device._id);
        try {
            const response = await fetch(`/api/nodes/${device._id}/disabled`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ isDisabled: !enable })
            });
            const result = await response.json().catch(() => ({}));
            if (response.ok) {
                toast.success(`${device.deviceName} ${enable ? 'enabled' : 'disabled'}.` + (result.chirpstack && result.chirpstack.enabled ? '\nAlso changed in ChirpStack.' : ''));
                setDevices((list) => list.map((d) => (d._id === device._id ? { ...d, isDisabled: !enable } : d)));
            } else {
                toast.error(result.error || 'Failed to change the device state');
            }
        } catch (error) {
            console.error('Error changing device state:', error);
            toast.error('Failed to connect to server');
        } finally {
            setSwitching(null);
        }
    };

    const handleDelete = async (id) => {
        const ok = await confirmDialog({
            title: 'Delete device?',
            message: 'This device will be removed from ChirpStack and from the dashboard. If ChirpStack cannot remove it, it is kept in both.',
            confirmText: 'Delete'
        });
        if (!ok) return;

        try {
            const response = await fetch(`/api/nodes/${id}`, {
                method: 'DELETE'
            });

            const result = await response.json().catch(() => ({}));
            if (response.ok) {
                toast.success('Device deleted successfully!' + chirpstackNote(result.chirpstack));
            } else {
                toast.error(result.error || 'Failed to delete device');
            }
            fetchDevices();
        } catch (error) {
            console.error('Error deleting device:', error);
            toast.error('Failed to connect to server');
        }
    };

    return (
        <div className={pageClass(isCollapsed)}>
            <h2 className="mb-5">Device Management</h2>

            <div className="bg-[color:var(--c-surface)] rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)] p-5">
                <h3 className="mt-0 mx-0 mb-1.5 text-[color:var(--c-text-2)]">Device List</h3>
                <p className={`text-[12px] mt-0 mx-0 mb-3.5 ${chirpstack.enabled ? 'text-[color:var(--c-success)]' : 'text-[color:var(--c-muted)]'}`}>
                    {chirpstack.enabled
                        ? 'ChirpStack sync is ON: creating, editing and deleting a device here also does it in ChirpStack (the Application ID must already exist there).'
                        : 'ChirpStack sync is OFF. Set CHIRPSTACK_API_URL and CHIRPSTACK_API_TOKEN in backend/.env to create devices in ChirpStack too.'}
                    {chirpstack.error ? ` (${chirpstack.error})` : ''}
                </p>

                <div className="border border-[color:var(--c-border)] rounded-[8px] overflow-x-auto [-webkit-overflow-scrolling:touch]">
                    <table className="w-full border-collapse table-fixed">
                        <colgroup>
                            {COLUMNS.map((c) => (<col key={c.key} style={{ width: c.width }} />))}
                        </colgroup>
                        <thead>
                            <tr>
                                {COLUMNS.map((c) => (<th key={c.key} className={thClass(c.key)}>{c.label}</th>))}
                            </tr>
                        </thead>
                        <tbody className="[&>tr:last-child>td]:border-b-0">
                            {devices.length === 0 && (
                                <tr>
                                    <td colSpan={COLUMNS.length} className="text-[14px] align-middle text-center text-[color:var(--c-muted)] py-6 px-3">
                                        No devices yet - click "Device" below to add your first one
                                    </td>
                                </tr>
                            )}

                            {devices.map((device, i) => (
                                <tr key={device._id} className={i % 2 === 0 ? 'bg-[color:var(--c-surface)]' : 'bg-[color:var(--c-surface-2)]'}>
                                    <td className={`${tdClass('deviceName')} font-semibold ${device.isDisabled ? 'text-[color:var(--c-muted)]' : ''}`}>{device.deviceName}</td>
                                    <td className={tdClass('devEui')}>{device.devEui}</td>
                                    <td className={tdClass('application')} title={device.applicationId}>
                                        {(applications.find(a => sameId(a.id, device.applicationId)) || {}).name || device.applicationId}
                                    </td>
                                    <td className={tdClass('mode')}>{device.mode}</td>
                                    <td className={tdClass('gateway')}>{device.gatewayName || '-'}</td>
                                    <td className={tdClass('profile')} title={device.deviceProfileId}>
                                        {(chirpstack.deviceProfiles.find(p => sameId(p.id, device.deviceProfileId)) || {}).name || '-'}
                                    </td>
                                    <td className={tdClass('status')}>
                                        <div className="flex items-center justify-center">
                                            <ToggleSwitch
                                                checked={!device.isDisabled}
                                                busy={switching === device._id}
                                                disabled={!!switching}
                                                onChange={(on) => toggleDevice(device, on)}
                                                label={`${device.deviceName} enabled`}
                                                title={device.isDisabled ? 'Disabled - click to enable' : 'Enabled - click to disable'}
                                            />
                                        </div>
                                    </td>
                                    <td className={tdClass('actions')}>
                                        <div className="flex items-center justify-center gap-2">
                                            <button type="button" className={`${iconBtn} bg-[#f39c12]`} onClick={() => handleEdit(device)} title="Edit device" aria-label={`Edit ${device.deviceName}`}><EditIcon /></button>
                                            <button type="button" className={`${iconBtn} bg-[#e74c3c]`} onClick={() => handleDelete(device._id)} title="Delete device" aria-label={`Delete ${device.deviceName}`}><TrashIcon /></button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {/* small outlined button in the centre: opens the pop-up window to add a device; green when the mouse is over it */}
                <div className="flex justify-center mt-4">
                    <button
                        type="button"
                        onClick={() => openCreate()}
                        title="Add a device"
                        className="inline-flex items-center justify-center gap-1.5 w-[160px] h-9 p-0 rounded-[4px] [border:2px_solid_#f39c12] bg-[color:var(--c-surface)] text-[#f39c12] text-[13px] font-semibold font-[inherit] cursor-pointer [transition:background-color_0.15s,_border-color_0.15s,_color_0.15s] hover:bg-[#27ae60] hover:border-[#27ae60] hover:text-white"
                    >
                        <PlusIcon size={15} />
                        Device
                    </button>
                </div>
            </div>

            {showForm && (
                <Modal
                    title={isEdit ? 'Edit device' : 'Add device'}
                    subtitle={chirpstack.enabled ? (isEdit ? 'Changes are saved here and in ChirpStack' : 'It is created here and in ChirpStack') : 'It is saved in the dashboard'}
                    onClose={closeForm}
                    maxWidth="680px"
                >
                    <form onSubmit={handleSubmit} className="grid grid-cols-2 max-[560px]:grid-cols-1 gap-4">
                        <label className={labelClass}>
                            Device Name
                            <input
                                type="text"
                                name="deviceName"
                                value={formData.deviceName}
                                onChange={handleChange}
                                className={fieldClass}
                                placeholder="e.g. mohan, lucky"
                                required
                                autoFocus
                            />
                        </label>
                        <label className={labelClass}>
                            Mode
                            <select
                                name="mode"
                                value={formData.mode}
                                onChange={handleChange}
                                className={fieldClass}
                            >
                                <option value="OTAA">OTAA</option>
                                <option value="ABP">ABP</option>
                            </select>
                        </label>

                        <div className={`${full} border border-[color:var(--c-border)] rounded-[8px] pt-3.5 px-4 pb-1 bg-[color:var(--c-surface-2)]`}>
                            <div className="flex items-center justify-between mb-3 gap-2.5 flex-wrap">
                                <strong className="text-[14px] text-[color:var(--c-text)]">Device identity and keys</strong>
                                <button
                                    type="button"
                                    onClick={generateKeys}
                                    className="h-8 py-0 px-3.5 bg-[#8e44ad] text-white border-none rounded-[6px] text-[13px] font-bold cursor-pointer"
                                    title={isEdit ? 'New Join EUI and Application Key (the Device EUI of an existing device stays)' : 'New Device EUI, Join EUI and Application Key'}
                                >
                                    Generate Key
                                </button>
                            </div>
                            <KeyField
                                label="Device EUI (EUI64)"
                                name="devEui"
                                value={formData.devEui}
                                onChange={handleChange}
                                onGenerate={!isEdit ? () => setFormData((f) => ({ ...f, devEui: generateEui() })) : undefined}
                                generateDisabledReason="The Device EUI of an existing device is kept (its data follows it). Create a new device for a new EUI."
                                maxLength={16}
                                placeholder="16 hex characters, e.g. 50c6c10d19c40cce"
                            />
                            <KeyField
                                label="Join EUI (EUI64)"
                                hint="(optional)"
                                name="joinEui"
                                value={formData.joinEui}
                                onChange={handleChange}
                                onGenerate={() => setFormData((f) => ({ ...f, joinEui: generateEui() }))}
                                maxLength={16}
                                placeholder="16 hex characters"
                            />
                            {formData.mode === 'OTAA' ? (
                                <KeyField
                                    label="Application Key"
                                    name="appKey"
                                    value={formData.appKey}
                                    onChange={handleChange}
                                    onGenerate={() => setFormData((f) => ({ ...f, appKey: generateAppKey() }))}
                                    maxLength={32}
                                    placeholder={isEdit ? 'Leave empty to keep the current key' : '32 hex characters, saved as the device key in ChirpStack'}
                                />
                            ) : (
                                <p className="text-[12px] text-[color:var(--c-muted)] m-0 mb-3.5">ABP devices have no Application Key. Switch Mode to OTAA to set one.</p>
                            )}
                            <p className="text-[12px] text-[color:var(--c-muted)] m-0 mb-3">
                                {chirpstack.enabled
                                    ? 'Copy the Application Key now: ChirpStack keeps it, this page cannot show it again.'
                                    : 'ChirpStack sync is OFF: the Application Key is not saved anywhere. Copy it into your device or ChirpStack yourself.'}
                            </p>
                        </div>

                        <label className={labelClass}>
                            Application ID
                            {applications.length > 0 ? (
                                <select
                                    name="applicationId"
                                    value={formData.applicationId}
                                    onChange={handleChange}
                                    className={fieldClass}
                                    required
                                >
                                    <option value="">Select application</option>
                                    {applications.map(a => (
                                        <option key={a.id} value={a.id}>{a.name} ({a.id})</option>
                                    ))}
                                    {formData.applicationId && !applications.some(a => sameId(a.id, formData.applicationId)) && (
                                        <option value={formData.applicationId}>{formData.applicationId} (not in ChirpStack list)</option>
                                    )}
                                </select>
                            ) : (
                                <input
                                    type="text"
                                    name="applicationId"
                                    value={formData.applicationId}
                                    onChange={handleChange}
                                    className={fieldClass}
                                    placeholder="Enter application ID"
                                    required
                                />
                            )}
                        </label>
                        <label className={labelClass}>
                            Gateway (optional)
                            <select
                                name="gatewayId"
                                value={formData.gatewayId}
                                onChange={handleChange}
                                className={fieldClass}
                            >
                                <option value="">No gateway</option>
                                {gateways.map((gateway) => (
                                    <option key={gateway._id} value={gateway._id}>
                                        {gateway.gatewayName}
                                    </option>
                                ))}
                            </select>
                        </label>

                        {chirpstack.enabled && (
                            <label className={`${labelClass} ${full}`}>
                                ChirpStack Device Profile
                                {chirpstack.deviceProfiles.length > 0 ? (
                                    <select
                                        name="deviceProfileId"
                                        value={isEdit ? formData.deviceProfileId : (formData.deviceProfileId || defaultProfileId)}
                                        onChange={handleChange}
                                        className={fieldClass}
                                    >
                                        {isEdit && <option value="">Keep current profile</option>}
                                        {chirpstack.deviceProfiles.map((p) => (
                                            <option key={p.id} value={p.id}>{p.name}</option>
                                        ))}
                                    </select>
                                ) : (
                                    <input
                                        type="text"
                                        name="deviceProfileId"
                                        value={isEdit ? formData.deviceProfileId : (formData.deviceProfileId || defaultProfileId)}
                                        onChange={handleChange}
                                        className={fieldClass}
                                        placeholder={isEdit ? 'Leave empty to keep the current profile' : 'Device profile ID from ChirpStack'}
                                    />
                                )}
                            </label>
                        )}

                        <div className={`${full} flex items-center gap-3 border border-[color:var(--c-border)] rounded-[8px] py-2.5 px-4 bg-[color:var(--c-surface-2)]`}>
                            <ToggleSwitch
                                checked={!formData.isDisabled}
                                onChange={(on) => setFormData((f) => ({ ...f, isDisabled: !on }))}
                                label="Device enabled"
                                title={formData.isDisabled ? 'Disabled - click to enable' : 'Enabled - click to disable'}
                            />
                            <div className="flex flex-col gap-0.5 min-w-0">
                                <strong className={`text-[14px] ${formData.isDisabled ? 'text-[color:var(--c-muted)]' : 'text-[color:var(--c-success)]'}`}>{formData.isDisabled ? 'Device disabled' : 'Device enabled'}</strong>
                                <span className="text-[12px] text-[color:var(--c-muted)]">
                                    {chirpstack.enabled
                                        ? 'Saved in ChirpStack too: a disabled device stays in the list, but ChirpStack ignores its uplinks.'
                                        : 'ChirpStack sync is OFF: the state is saved in the dashboard only.'}
                                </span>
                            </div>
                        </div>

                        <p className={`${full} text-[12px] text-[color:var(--c-muted)] m-0`}>
                            The MQTT topic is generated automatically from the Application ID and Device EUI,
                            saved with the device, and subscribed to as soon as the device is created.
                        </p>

                        <div className={`${full} flex justify-end gap-3 mt-1 max-[420px]:flex-col-reverse max-[420px]:[&>button]:w-full`}>
                            <button type="button" onClick={closeForm} disabled={saving} className={`${MODAL_BTN} ${MODAL_BTN_CANCEL}`}>Cancel</button>
                            <button type="submit" disabled={saving} className={`${MODAL_BTN} ${MODAL_BTN_PRIMARY} ${saving ? 'opacity-[0.6]' : ''}`}>{saving ? 'Saving...' : (isEdit ? 'Update' : 'Create')}</button>
                        </div>
                    </form>
                </Modal>
            )}
        </div>
    );
}
