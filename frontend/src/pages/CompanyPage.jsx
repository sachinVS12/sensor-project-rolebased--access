import { useEffect, useRef, useState } from 'react';
import { toast } from '../utils/toast';
import { confirmDialog } from '../utils/confirm';
import { asList, sameId } from '../utils/ids';
import Modal from '../components/common/Modal';
import { MODAL_BTN, MODAL_BTN_CANCEL, MODAL_BTN_DANGER, MODAL_BTN_PRIMARY } from '../components/common/modalClasses';
import { pageClass } from '../utils/layout';

const EMPTY_FORM = { companyName: '', networkId: '' };

const iconProps = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const PlusIcon = ({ size = 16 }) => (<svg {...iconProps} width={size} height={size}><path d="M12 5v14" /><path d="M5 12h14" /></svg>);
const EditIcon = () => (<svg {...iconProps} width={16} height={16}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>);
const BuildingIcon = () => (<svg {...iconProps} width={20} height={20}><path d="M4 21V4a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v17" /><path d="M15 9h4a1 1 0 0 1 1 1v11" /><path d="M2 21h20" /><path d="M8 7h3" /><path d="M8 11h3" /><path d="M8 15h3" /></svg>);
const NetworkIcon = () => (<svg {...iconProps} width={20} height={20}><circle cx="12" cy="5" r="2.5" /><circle cx="5" cy="19" r="2.5" /><circle cx="19" cy="19" r="2.5" /><path d="M12 7.5v4.5" /><path d="M12 12 6.5 17" /><path d="M12 12l5.5 5" /></svg>);
const InfoIcon = () => (<svg {...iconProps} width={22} height={22} strokeWidth={1.8}><circle cx="12" cy="12" r="9.5" /><path d="M12 11v5" /><path d="M12 7.5v.01" /></svg>);
const SearchIcon = () => (<svg {...iconProps} width={16} height={16}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>);
const TrashIcon = () => (<svg {...iconProps} width={16} height={16}><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /></svg>);

// Column widths of the table (fixed layout, they add up to 100%, so the headers and the cells always line up); Actions is centred
const COLUMNS = [
    { key: 'companyName', label: 'Company Name', width: '23%', align: 'left' },
    { key: 'networkName', label: 'Network Name', width: '36%', align: 'left' },
    { key: 'networkId', label: 'Network ID', width: '27%', align: 'left' },
    { key: 'actions', label: 'Actions', width: '14%', align: 'right' },
];

// the networks that can be allocated: the tenants saved in Settings > Tenant Keys (name + ID only, no token)
async function fetchNetworks() {
    const res = await fetch('/api/network/saved-tenants', { cache: 'no-store' });
    const data = await res.json().catch(() => []);
    return res.ok ? asList(data) : [];
}

// Companies Page Component - the company list. The small "+ Company" button under the table and the pencil icon of a row
// both open the same pop-up window (add / edit); the table itself is never edited in place.
export default function CompanyPage({ isCollapsed }) {
    const [companies, setCompanies] = useState([]);
    const [networks, setNetworks] = useState([]);        // [{ id, name, credentialId }] for the dropdown
    const [loading, setLoading] = useState(true);
    const [showForm, setShowForm] = useState(false);     // the add / edit pop-up window is open
    const [editingId, setEditingId] = useState(null);    // null = adding a new company, otherwise the one being edited
    const [form, setForm] = useState(EMPTY_FORM);
    const [saving, setSaving] = useState(false);
    const [networkError, setNetworkError] = useState('');   // the server refused the tenant ID (already assigned to another company)
    const [viewingId, setViewingId] = useState(null);   // the company open in the details window
    const [search, setSearch] = useState('');            // filter of the list (company name, network name or network ID)
    const alive = useRef(true);
    useEffect(() => () => { alive.current = false; }, []);

    const fetchCompanies = async () => {
        try {
            const response = await fetch('/api/companies', { cache: 'no-store' });
            const data = await response.json().catch(() => []);
            if (alive.current) setCompanies(response.ok ? asList(data) : []);
            if (!response.ok) toast.error((data && data.error) || 'Failed to load companies');
        } catch (error) {
            console.error('Error fetching companies:', error);
            toast.error('Failed to connect to server');
        } finally {
            if (alive.current) setLoading(false);
        }
    };

    const loadNetworks = async () => {
        try {
            const list = await fetchNetworks();
            if (alive.current) setNetworks(list);
        } catch (error) {
            console.error('Error fetching networks:', error);
        }
    };

    useEffect(() => {
        fetchCompanies();
        loadNetworks();
    }, []);

    const isEdit = editingId !== null;
    // one tenant ID belongs to one company: the company (other than the one being edited) that already has the chosen tenant ID
    const takenBy = form.networkId ? companies.find((c) => c._id !== editingId && sameId(c.networkId, form.networkId)) || null : null;
    const networkProblem = takenBy
        ? `This tenant ID is already assigned to another company (${takenBy.companyName}). Choose a different tenant ID.`
        : networkError;
    const setField = (field) => (e) => {
        if (field === 'networkId') setNetworkError('');
        setForm((prev) => ({ ...prev, [field]: e.target.value }));
    };

    const openCreate = () => {
        setEditingId(null);
        setForm(EMPTY_FORM);
        setNetworkError('');
        setShowForm(true);
        loadNetworks();   // pick up a tenant that was saved in Settings a moment ago
        fetchCompanies(); // the tenant IDs already assigned must be the current ones
    };

    const startEdit = (company) => {
        setForm({ companyName: company.companyName || '', networkId: String(company.networkId || '').toLowerCase() });
        setEditingId(company._id);
        setNetworkError('');
        setShowForm(true);
        loadNetworks();
        fetchCompanies();
    };

    const closeForm = () => {
        if (saving) return;
        setShowForm(false);
        setEditingId(null);
        setForm(EMPTY_FORM);
    };

    // Submit of the pop-up window: creates the company, or saves the changes of the edited one
    const saveCompany = async (e) => {
        e.preventDefault();
        if (saving) return;
        if (!form.companyName.trim()) { toast.warning('Enter the company name'); return; }
        if (!form.networkId) { toast.warning('Select a network'); return; }
        if (takenBy) { toast.warning(networkProblem); return; }
        setSaving(true);
        try {
            const response = await fetch(isEdit ? `/api/companies/${editingId}` : '/api/companies', {
                method: isEdit ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ companyName: form.companyName.trim(), networkId: form.networkId }),
            });
            const result = await response.json().catch(() => ({}));
            if (response.ok) {
                toast.success(isEdit ? 'Company updated successfully!' : 'Company created successfully!');
                await fetchCompanies();
                setShowForm(false);
                setEditingId(null);
                setForm(EMPTY_FORM);
            } else if (response.status === 409 && result.field === 'networkId') {
                setNetworkError(result.error);   // shown under the dropdown
                fetchCompanies();
            } else {
                toast.error(result.error || 'Failed to save company');
            }
        } catch (error) {
            console.error('Error saving company:', error);
            toast.error('Failed to connect to server');
        } finally {
            if (alive.current) setSaving(false);
        }
    };

    const handleDelete = async (company) => {
        const ok = await confirmDialog({
            title: 'Delete company?',
            message: `"${company.companyName}" will be removed from the dashboard. The network allocated to it is not changed.`,
            confirmText: 'Delete',
        });
        if (!ok) return false;

        try {
            const response = await fetch(`/api/companies/${company._id}`, { method: 'DELETE' });
            const result = await response.json().catch(() => ({}));
            if (response.ok) toast.success('Company deleted successfully!');
            else toast.error(result.error || 'Failed to delete company');
            fetchCompanies();
            return response.ok;
        } catch (error) {
            console.error('Error deleting company:', error);
            toast.error('Failed to connect to server');
            return false;
        }
    };

    // the details window: Edit and Delete are also here
    const viewed = viewingId ? companies.find((c) => c._id === viewingId) || null : null;
    const when = (v) => {
        const d = v ? new Date(v) : null;
        return d && !Number.isNaN(d.getTime()) ? d.toLocaleString() : '-';
    };

    // The dropdown: every saved network, "Name (ID)". A company keeps working when its network is no longer saved:
    // that network is added to the list of the edit window, marked as not saved.
    const editing = isEdit ? companies.find((c) => c._id === editingId) : null;
    const options = networks.map((n) => ({ id: String(n.id).toLowerCase(), name: n.name, missing: false }));
    if (editing && editing.networkId && !options.some((o) => sameId(o.id, editing.networkId))) {
        options.unshift({ id: String(editing.networkId).toLowerCase(), name: editing.networkName || 'Unknown network', missing: true });
    }
    const ownerOf = (id) => companies.find((c) => c._id !== editingId && sameId(c.networkId, id));
    const optionLabel = (o) => {
        const owner = ownerOf(o.id);
        return `${o.name || 'Unnamed network'} (${o.id})${o.missing ? ' - not saved in Settings' : ''}${owner ? ` - assigned to ${owner.companyName}` : ''}`;
    };
    const fieldErrorClass = 'block w-full h-9.5 py-0 px-2.5 m-0 box-border border border-[color:var(--c-danger)] rounded-[6px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none';

    // ── list shown (search) and the numbers of the cards ──
    const term = search.trim().toLowerCase();
    const shown = term
        ? companies.filter((c) => [c.companyName, c.networkName, c.networkId].some((v) => String(v || '').toLowerCase().includes(term)))
        : companies;
    // saved networks that no company has yet
    const networksFree = networks.filter((n) => !companies.some((c) => sameId(c.networkId, n.id))).length;

    // ── styles ──────────────────────────────────────────
    const alignClass = (key) => {
        const x = COLUMNS.find((c) => c.key === key).align;
        return x === 'right' ? 'text-right' : x === 'center' ? 'text-center' : 'text-left';
    };
    // compact table: header row 40 px, body rows 52 px, 16 px left / right
    const thClass = (key) => `h-[40px] py-0 pl-4 ${key === 'actions' ? 'pr-[24px]' : 'pr-4'} ${alignClass(key)} bg-[color:var(--c-surface-2)] text-[color:var(--c-text-2)] text-[12px] font-bold uppercase tracking-[0.06em] border-b border-b-[color:var(--c-border)]`;
    const tdClass = (key) => `h-[52px] py-0 pl-4 ${key === 'actions' ? 'pr-[16px]' : 'pr-4'} ${alignClass(key)} border-b border-b-[color:var(--c-border)] text-[14px] leading-[1.4] text-[color:var(--c-text-2)] align-middle [overflow-wrap:anywhere]`;
    const fieldClass = 'block w-full h-9.5 py-0 px-2.5 m-0 box-border border border-[color:var(--c-border-strong)] rounded-[6px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none';
    const labelClass = 'flex flex-col gap-1.5 text-[13px] font-semibold text-[color:var(--c-text-2)]';
    const ghostBtn = 'w-8 h-8 p-0 inline-flex items-center justify-center border-none rounded-[6px] bg-transparent text-[color:var(--c-muted)] opacity-80 cursor-pointer [transition:background-color_0.15s,_color_0.15s,_opacity_0.15s] hover:opacity-100 hover:bg-[color:var(--c-surface-2)]';
    // the three cards: small, side by side (icon on the left, label + number on the right), 72 px high
    const CARD_BOX = 'relative overflow-hidden box-border h-[72px] min-w-0 flex items-center justify-between gap-3 px-5 rounded-[10px] bg-[color:var(--c-surface)] border border-[color:var(--c-border)] [box-shadow:0_1px_3px_rgba(15,23,42,0.1)]';
    const CIRCLE = 'absolute -top-[40px] -right-[40px] w-[80px] h-[80px] rounded-full border';   // a quarter of it shows in the corner
    const TILE = 'relative shrink-0 w-[40px] h-[40px] inline-flex items-center justify-center rounded-[10px] border';
    const CARD_LABEL = 'relative m-0 text-[11px] leading-4 font-bold uppercase tracking-[0.06em] text-[color:var(--c-muted)]';
    const CARD_VALUE = 'relative m-0 text-[24px] leading-6 font-bold text-[color:var(--c-text)]';

    return (
        <div className={pageClass(isCollapsed)}>
            <div className="flex items-start justify-between gap-4 flex-wrap mb-4">
                <div className="min-w-0">
                    <h2 className="m-0 mb-1.5">Companies</h2>
                    <p className="text-[12px] m-0 text-[color:var(--c-muted)]">
                        Each company has one network (tenant ID) allocated to it, and a tenant ID can belong to one company only. The networks are the tenants saved in Settings &gt; Tenant Keys.
                    </p>
                </div>
            </div>

            {/* the three cards: numbers of the list and a tip */}
            <div className="grid grid-cols-3 gap-4 mb-4 w-full max-[700px]:grid-cols-1">
                <div className={CARD_BOX}>
                    <div className={`${CIRCLE} bg-[color:color-mix(in_srgb,var(--c-accent2)_9%,transparent)] border-[color:color-mix(in_srgb,var(--c-accent2)_16%,transparent)]`} aria-hidden="true" />
                    <div className={`${TILE} text-[color:var(--c-accent2)] bg-[color:color-mix(in_srgb,var(--c-accent2)_11%,transparent)] border-[color:color-mix(in_srgb,var(--c-accent2)_26%,transparent)]`}><BuildingIcon /></div>
                    <p className={`${CARD_LABEL} flex-1 min-w-0`}>Total Companies</p>
                    <p className={`${CARD_VALUE} m-0 shrink-0`}>{companies.length}</p>
                </div>
                <div className={CARD_BOX}>
                    <div className={`${CIRCLE} bg-[color:color-mix(in_srgb,var(--c-success)_9%,transparent)] border-[color:color-mix(in_srgb,var(--c-success)_16%,transparent)]`} aria-hidden="true" />
                    <div className={`${TILE} text-[color:var(--c-success)] bg-[color:color-mix(in_srgb,var(--c-success)_11%,transparent)] border-[color:color-mix(in_srgb,var(--c-success)_26%,transparent)]`}><NetworkIcon /></div>
                    <p className={`${CARD_LABEL} flex-1 min-w-0`}>Networks Available</p>
                    <p className={`${CARD_VALUE} m-0 shrink-0`}>{networksFree}</p>
                </div>
                <div className="box-border h-[72px] min-w-0 flex items-center justify-between gap-3 px-5 rounded-[10px] bg-[color:var(--c-surface)] border border-[color:var(--c-border)]">
                    <div className="min-w-0">
                        <p className="m-0 mb-0.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[color:var(--c-muted)] opacity-80">Tip</p>
                        <p className="m-0 text-[12px] leading-[1.35] font-medium text-[color:var(--c-muted)]">Click a company row to view full details</p>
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
                            placeholder="Search companies..."
                            aria-label="Search companies"
                            className="block w-full h-9 py-0 pr-3 pl-[34px] m-0 box-border border border-[color:var(--c-border)] rounded-[6px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none focus:border-[color:var(--c-accent)]"
                        />
                    </div>
                    <button
                        type="button"
                        onClick={openCreate}
                        title="Add a company"
                        className="ml-auto inline-flex items-center justify-center gap-1.5 h-9 py-0 px-4 border-none rounded-[6px] bg-[color:var(--c-accent)] text-[color:var(--c-on-accent)] text-[14px] font-semibold font-[inherit] cursor-pointer [transition:background-color_0.15s] hover:bg-[color:var(--c-accent-hover)] focus-visible:[outline:2px_solid_var(--c-accent)] focus-visible:[outline-offset:2px]"
                    >
                        <PlusIcon size={16} />
                        New Company
                    </button>
                </div>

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
                        {shown.length === 0 && (
                            <tr>
                                <td colSpan={COLUMNS.length} className="text-[13px] align-middle text-center text-[color:var(--c-muted)] py-6 px-3">
                                    {loading
                                        ? 'Loading companies...'
                                        : companies.length === 0
                                            ? 'No companies yet - click "New Company" to add your first one'
                                            : 'No company matches your search'}
                                </td>
                            </tr>
                        )}

                        {shown.map((company) => (
                            <tr
                                key={company._id}
                                tabIndex={0}
                                onClick={() => setViewingId(company._id)}
                                onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setViewingId(company._id); } }}
                                title="Click to view details"
                                className="cursor-pointer [transition:background-color_0.12s] hover:bg-[color:var(--c-surface-2)] focus-visible:[outline:2px_solid_var(--c-accent)] focus-visible:[outline-offset:-2px]"
                            >
                                <td className={`${tdClass('companyName')} font-semibold text-[color:var(--c-text)]`}>{company.companyName}</td>
                                <td className={tdClass('networkName')}>{company.networkName || '-'}</td>
                                <td className={`${tdClass('networkId')} text-[13px] text-[color:var(--c-muted)]`}>{company.networkId}</td>
                                <td className={tdClass('actions')}>
                                    <div className="flex items-center justify-end gap-2">
                                        <button type="button" className={`${ghostBtn} hover:text-[color:var(--c-accent)]`} onClick={(e) => { e.stopPropagation(); startEdit(company); }} title="Edit company" aria-label={`Edit ${company.companyName}`}><EditIcon /></button>
                                        <button type="button" className={`${ghostBtn} hover:text-[color:var(--c-danger)]`} onClick={(e) => { e.stopPropagation(); handleDelete(company); }} title="Delete company" aria-label={`Delete ${company.companyName}`}><TrashIcon /></button>
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {viewed && !showForm && (
                <Modal
                    title={viewed.companyName}
                    subtitle="Company details"
                    onClose={() => setViewingId(null)}
                    maxWidth="560px"
                >
                    <dl className="grid grid-cols-2 max-[480px]:grid-cols-1 gap-x-6 gap-y-5 m-0">
                        {[
                            ['Company Name', viewed.companyName],
                            ['Network Name', viewed.networkName || '-'],
                            ['Created', when(viewed.createdAt)],
                            ['Last Updated', when(viewed.updatedAt)],
                        ].map(([label, value]) => (
                            <div key={label} className="min-w-0">
                                <dt className="text-[12px] font-bold uppercase tracking-[0.06em] text-[color:var(--c-muted)] mb-1">{label}</dt>
                                <dd className="m-0 text-[15px] text-[color:var(--c-text)] [overflow-wrap:anywhere]">{value}</dd>
                            </div>
                        ))}
                        <div className="col-span-2 max-[480px]:col-span-1 min-w-0">
                            <dt className="text-[12px] font-bold uppercase tracking-[0.06em] text-[color:var(--c-muted)] mb-1">Network ID</dt>
                            <dd className="m-0 text-[14px] font-mono text-[color:var(--c-text)] [overflow-wrap:anywhere]">{viewed.networkId}</dd>
                            {viewed.networkSaved === false && (
                                <p className="m-0 mt-1.5 text-[12px] text-[color:var(--c-warning)]">This network is no longer saved in Settings &gt; Tenant Keys.</p>
                            )}
                        </div>
                    </dl>
                    <div className="flex justify-end gap-3 mt-6 max-[420px]:flex-col-reverse max-[420px]:[&>button]:w-full">
                        <button type="button" onClick={() => setViewingId(null)} className={`${MODAL_BTN} ${MODAL_BTN_CANCEL}`}>Close</button>
                        <button type="button" onClick={async () => { if (await handleDelete(viewed)) setViewingId(null); }} className={`${MODAL_BTN} ${MODAL_BTN_DANGER}`}>Delete</button>
                        <button type="button" onClick={() => { const c = viewed; setViewingId(null); startEdit(c); }} className={`${MODAL_BTN} ${MODAL_BTN_PRIMARY}`}>Edit</button>
                    </div>
                </Modal>
            )}

            {showForm && (
                <Modal
                    title={isEdit ? 'Edit company' : 'Add company'}
                    subtitle="Enter the company name and choose the network allocated to it"
                    onClose={closeForm}
                    maxWidth="520px"
                >
                    <form onSubmit={saveCompany} className="grid grid-cols-1 gap-4">
                        <label className={labelClass}>
                            Company Name
                            <input className={fieldClass} type="text" placeholder="Company name" required autoFocus maxLength={100} value={form.companyName} onChange={setField('companyName')} />
                        </label>
                        <label className={labelClass}>
                            Tenant ID (Allocated Network)
                            <select className={networkProblem ? fieldErrorClass : fieldClass} required value={form.networkId} onChange={setField('networkId')} aria-invalid={!!networkProblem} aria-describedby={networkProblem ? 'company-network-error' : undefined}>
                                <option value="">{options.length ? 'Select network' : 'No saved networks'}</option>
                                {options.map((o) => (<option key={o.id} value={o.id}>{optionLabel(o)}</option>))}
                            </select>
                            {networkProblem && (
                                <span id="company-network-error" role="alert" className="text-[12px] font-semibold text-[color:var(--c-danger)]">{networkProblem}</span>
                            )}
                            {options.length === 0 && (
                                <span className="text-[12px] font-normal text-[color:var(--c-muted)]">
                                    Save a tenant in Settings &gt; Tenant Keys first; it then appears in this list.
                                </span>
                            )}
                        </label>
                        <div className="flex justify-end gap-3 mt-1.5 max-[420px]:flex-col-reverse max-[420px]:[&>button]:w-full">
                            <button type="button" onClick={closeForm} disabled={saving} className={`${MODAL_BTN} ${MODAL_BTN_CANCEL}`}>Cancel</button>
                            <button type="submit" disabled={saving || !!takenBy} className={`${MODAL_BTN} ${MODAL_BTN_PRIMARY} ${saving || takenBy ? 'opacity-[0.6] cursor-not-allowed' : ''}`}>{saving ? 'Saving...' : (isEdit ? 'Save' : 'Create')}</button>
                        </div>
                    </form>
                </Modal>
            )}
        </div>
    );
}
