import { useEffect, useRef, useState } from 'react';
import { toast } from '../utils/toast';
import { confirmDialog } from '../utils/confirm';
import { asList } from '../utils/ids';
import Modal from '../components/common/Modal';
import { MODAL_BTN, MODAL_BTN_CANCEL, MODAL_BTN_PRIMARY } from '../components/common/modalClasses';
import { pageClass } from '../utils/layout';

const EMPTY_FORM = { fullName: '', email: '', password: '', confirmPassword: '', companyId: '', assignAccess: 'all' };
const FALLBACK_CATALOG = { features: [], actions: [], assignAccess: ['all', 'none'] };

// what "Assign Page Permissions" means (the values are the ones the server accepts)
const ACCESS = {
    all: { badge: 'All Components', option: 'All — Full access to all Digital Meters and Graphs on Assign Page' },
    none: { badge: 'No Access', option: 'None — No Digital Meters or Graphs on Assign Page' },
};

const iconProps = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const PlusIcon = () => (<svg {...iconProps}><path d="M12 5v14" /><path d="M5 12h14" /></svg>);
const SearchIcon = () => (<svg {...iconProps}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>);
const EditIcon = () => (<svg {...iconProps}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>);
const TrashIcon = () => (<svg {...iconProps}><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /></svg>);
const GearIcon = () => (<svg {...iconProps}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" /></svg>);
const UsersIcon = () => (<svg {...iconProps} width={20} height={20}><circle cx="9" cy="8" r="3.2" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.6a3.2 3.2 0 0 1 0 6.2" /><path d="M18 14.2a6.5 6.5 0 0 1 3.5 5.8" /></svg>);
const BuildingIcon = () => (<svg {...iconProps} width={20} height={20}><path d="M4 21V4a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v17" /><path d="M15 9h4a1 1 0 0 1 1 1v11" /><path d="M2 21h20" /><path d="M8 7h3" /><path d="M8 11h3" /><path d="M8 15h3" /></svg>);
const BarsIcon = () => (<svg {...iconProps} width={20} height={20}><path d="M4 20V10" /><path d="M10 20V4" /><path d="M16 20v-8" /><path d="M22 20H2" /></svg>);
const ShieldIcon = () => (<svg {...iconProps} width={18} height={18}><path d="M12 3 4.5 6v5.5c0 4.6 3 8.3 7.5 9.5 4.5-1.2 7.5-4.9 7.5-9.5V6Z" /></svg>);

// "Gateway (6)": the feature and how many scopes it has (a single scope shows just the name)
const scopeLabel = (label, n) => (n > 1 ? `${label} (${n})` : label);

// Managers Page Component - the manager list. "+ New Manager" and the pencil icon of a row open the same pop-up window
// (create / edit); the gear icon of a row opens the feature scopes window.
export default function ManagerPage({ isCollapsed }) {
    const [managers, setManagers] = useState([]);
    const [companies, setCompanies] = useState([]);
    const [catalog, setCatalog] = useState(FALLBACK_CATALOG);   // { features, actions } from GET /api/managers/scopes
    const [loading, setLoading] = useState(true);
    const [filterCompany, setFilterCompany] = useState('');     // '' = All Companies
    const [search, setSearch] = useState('');
    const [showForm, setShowForm] = useState(false);
    const [editingId, setEditingId] = useState(null);           // null = adding a new manager
    const [form, setForm] = useState(EMPTY_FORM);
    const [fieldError, setFieldError] = useState({ field: '', message: '' });
    const [saving, setSaving] = useState(false);
    const [scopesId, setScopesId] = useState(null);             // the manager whose feature scopes window is open
    const [scopesDraft, setScopesDraft] = useState({});         // { feature: [actions] } being edited
    const alive = useRef(true);
    useEffect(() => () => { alive.current = false; }, []);

    const getJson = async (url) => {
        const response = await fetch(url, { cache: 'no-store' });
        const data = await response.json().catch(() => null);
        return { ok: response.ok, data };
    };

    const fetchManagers = async () => {
        try {
            const { ok, data } = await getJson('/api/managers');
            if (alive.current) setManagers(ok ? asList(data) : []);
            if (!ok) toast.error((data && data.error) || 'Failed to load managers');
        } catch (error) {
            console.error('Error fetching managers:', error);
            toast.error('Failed to connect to server');
        } finally {
            if (alive.current) setLoading(false);
        }
    };

    const fetchCompanies = async () => {
        try {
            const { ok, data } = await getJson('/api/companies');
            if (alive.current) setCompanies(ok ? asList(data) : []);
        } catch (error) {
            console.error('Error fetching companies:', error);
        }
    };

    useEffect(() => {
        fetchManagers();
        fetchCompanies();
        getJson('/api/managers/scopes')
            .then(({ ok, data }) => { if (ok && data && alive.current) setCatalog({ ...FALLBACK_CATALOG, ...data }); })
            .catch((error) => console.error('Error fetching scopes:', error));
    }, []);

    const isEdit = editingId !== null;
    const setField = (field) => (e) => {
        if (fieldError.field === field) setFieldError({ field: '', message: '' });
        setForm((prev) => ({ ...prev, [field]: e.target.value }));
    };

    const openCreate = () => {
        setEditingId(null);
        setForm({ ...EMPTY_FORM, companyId: filterCompany || (companies[0] ? companies[0]._id : '') });
        setFieldError({ field: '', message: '' });
        setShowForm(true);
        fetchCompanies();   // a company that was added a moment ago
    };

    const startEdit = (manager) => {
        setForm({ ...EMPTY_FORM, fullName: manager.fullName || '', email: manager.email || '', companyId: manager.companyId || '', assignAccess: manager.assignAccess || 'all' });
        setEditingId(manager._id);
        setFieldError({ field: '', message: '' });
        setShowForm(true);
        fetchCompanies();
    };

    const closeForm = () => {
        if (saving) return;
        setShowForm(false);
        setEditingId(null);
        setForm(EMPTY_FORM);
    };

    const problem = (field, message) => { setFieldError({ field, message }); toast.warning(message); };

    // Submit of the pop-up window: creates the manager, or saves the changes of the edited one
    const saveManager = async (e) => {
        e.preventDefault();
        if (saving) return;
        if (!form.fullName.trim()) return problem('fullName', 'Enter the full name');
        if (!form.email.trim()) return problem('email', 'Enter the email address');
        if (!isEdit && !form.password) return problem('password', 'Enter a password');
        if (form.password && form.password.length < 8) return problem('password', 'Password must be at least 8 characters');
        if (form.password !== form.confirmPassword) return problem('confirmPassword', 'The two passwords do not match');
        if (!form.companyId) return problem('companyId', 'Select a company');
        setSaving(true);
        try {
            const response = await fetch(isEdit ? `/api/managers/${editingId}` : '/api/managers', {
                method: isEdit ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    fullName: form.fullName.trim(),
                    email: form.email.trim(),
                    password: form.password,
                    companyId: form.companyId,
                    assignAccess: form.assignAccess,
                }),
            });
            const result = await response.json().catch(() => ({}));
            if (response.ok) {
                toast.success(isEdit ? 'Manager updated successfully!' : 'Manager created successfully!');
                await fetchManagers();
                setShowForm(false);
                setEditingId(null);
                setForm(EMPTY_FORM);
            } else {
                if (result.field) setFieldError({ field: result.field, message: result.error });
                toast.error(result.error || 'Failed to save manager');
            }
        } catch (error) {
            console.error('Error saving manager:', error);
            toast.error('Failed to connect to server');
        } finally {
            if (alive.current) setSaving(false);
        }
    };

    const handleDelete = async (manager) => {
        const ok = await confirmDialog({
            title: 'Delete manager?',
            message: `"${manager.fullName}" (${manager.email}) will be removed and can no longer be assigned to ${manager.companyName || 'a company'}.`,
            confirmText: 'Delete',
        });
        if (!ok) return;
        try {
            const response = await fetch(`/api/managers/${manager._id}`, { method: 'DELETE' });
            const result = await response.json().catch(() => ({}));
            if (response.ok) toast.success('Manager deleted successfully!');
            else toast.error(result.error || 'Failed to delete manager');
            fetchManagers();
        } catch (error) {
            console.error('Error deleting manager:', error);
            toast.error('Failed to connect to server');
        }
    };

    // ── feature scopes window (gear icon) ──
    const scopesManager = scopesId ? managers.find((m) => m._id === scopesId) || null : null;
    const openScopes = (manager) => {
        setScopesDraft(JSON.parse(JSON.stringify(manager.featureScopes || {})));
        setScopesId(manager._id);
    };
    const toggleScope = (feature, action) => setScopesDraft((prev) => {
        const list = prev[feature] || [];
        const next = list.includes(action) ? list.filter((a) => a !== action) : [...list, action];
        const copy = { ...prev };
        if (next.length) copy[feature] = next; else delete copy[feature];
        return copy;
    });
    const allActions = catalog.actions.map((a) => a.key);
    const toggleFeature = (feature) => setScopesDraft((prev) => {
        const copy = { ...prev };
        if ((prev[feature] || []).length === allActions.length) delete copy[feature]; else copy[feature] = [...allActions];
        return copy;
    });
    const setEveryFeature = (on) => setScopesDraft(on ? Object.fromEntries(catalog.features.map((f) => [f.key, [...allActions]])) : {});
    const closeScopes = () => { if (!saving) setScopesId(null); };

    const saveScopes = async () => {
        if (!scopesManager || saving) return;
        setSaving(true);
        try {
            const response = await fetch(`/api/managers/${scopesManager._id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    fullName: scopesManager.fullName,
                    email: scopesManager.email,
                    companyId: scopesManager.companyId || '',
                    assignAccess: scopesManager.assignAccess,
                    featureScopes: scopesDraft,
                }),
            });
            const result = await response.json().catch(() => ({}));
            if (response.ok) {
                toast.success('Feature scopes saved!');
                await fetchManagers();
                setScopesId(null);
            } else {
                toast.error(result.error || 'Failed to save feature scopes');
            }
        } catch (error) {
            console.error('Error saving feature scopes:', error);
            toast.error('Failed to connect to server');
        } finally {
            if (alive.current) setSaving(false);
        }
    };

    // ── list shown (company filter + search) and the numbers of the cards ──
    const term = search.trim().toLowerCase();
    const shown = managers.filter((m) => (!filterCompany || m.companyId === filterCompany)
        && (!term || [m.fullName, m.email, m.companyName].some((v) => String(v || '').toLowerCase().includes(term))));
    const average = companies.length ? (managers.length / companies.length).toFixed(1) : '0.0';
    const featureLabel = (key) => (catalog.features.find((f) => f.key === key) || { label: key }).label;

    // ── styles (same compact look as the Companies page) ──
    const thClass = (width, align = 'text-left') => `${width} ${align} h-[40px] py-0 pl-4 pr-4 bg-[color:var(--c-surface-2)] text-[color:var(--c-text-2)] text-[12px] font-bold uppercase tracking-[0.06em] border-b border-b-[color:var(--c-border)]`;
    const tdClass = 'h-[52px] py-0 pl-4 pr-4 border-b border-b-[color:var(--c-border)] text-[14px] leading-[1.4] text-[color:var(--c-text-2)] align-middle [overflow-wrap:anywhere]';
    const fieldClass = 'block w-full h-9.5 py-0 px-2.5 m-0 box-border border border-[color:var(--c-border-strong)] rounded-[6px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none focus:border-[color:var(--c-accent)]';
    const fieldErrorClass = fieldClass.replace('border-[color:var(--c-border-strong)]', 'border-[color:var(--c-danger)]');
    const inputClass = (field) => (fieldError.field === field ? fieldErrorClass : fieldClass);
    const labelClass = 'flex flex-col gap-1.5 text-[12px] font-bold uppercase tracking-[0.06em] text-[color:var(--c-text-2)]';
    const errorText = (field) => (fieldError.field === field ? <span role="alert" className="text-[12px] font-semibold normal-case tracking-normal text-[color:var(--c-danger)]">{fieldError.message}</span> : null);
    const ghostBtn = 'w-8 h-8 p-0 inline-flex items-center justify-center border-none rounded-[6px] bg-transparent text-[color:var(--c-muted)] opacity-80 cursor-pointer [transition:background-color_0.15s,_color_0.15s,_opacity_0.15s] hover:opacity-100 hover:bg-[color:var(--c-surface-2)]';
    const CARD_BOX = 'relative overflow-hidden box-border h-[72px] min-w-0 flex items-center justify-between gap-3 px-5 rounded-[10px] bg-[color:var(--c-surface)] border border-[color:var(--c-border)] [box-shadow:0_1px_3px_rgba(15,23,42,0.1)]';
    const CIRCLE = 'absolute -top-[40px] -right-[40px] w-[80px] h-[80px] rounded-full border';
    const TILE = 'relative shrink-0 w-[40px] h-[40px] inline-flex items-center justify-center rounded-[10px] border';
    const CARD_LABEL = 'relative m-0 text-[11px] leading-4 font-bold uppercase tracking-[0.06em] text-[color:var(--c-muted)] flex-1 min-w-0';
    const CARD_VALUE = 'relative m-0 text-[24px] leading-6 font-bold text-[color:var(--c-text)] shrink-0';
    // full class names on purpose: Tailwind only creates the classes it can read in the source
    const TILE_TONE = {
        danger: 'text-[color:var(--c-danger)] bg-[color:color-mix(in_srgb,var(--c-danger)_11%,transparent)] border-[color:color-mix(in_srgb,var(--c-danger)_26%,transparent)]',
        accent2: 'text-[color:var(--c-accent2)] bg-[color:color-mix(in_srgb,var(--c-accent2)_11%,transparent)] border-[color:color-mix(in_srgb,var(--c-accent2)_26%,transparent)]',
        accent: 'text-[color:var(--c-accent)] bg-[color:color-mix(in_srgb,var(--c-accent)_11%,transparent)] border-[color:color-mix(in_srgb,var(--c-accent)_26%,transparent)]',
    };
    const CIRCLE_TONE = {
        danger: 'bg-[color:color-mix(in_srgb,var(--c-danger)_9%,transparent)] border-[color:color-mix(in_srgb,var(--c-danger)_16%,transparent)]',
        accent2: 'bg-[color:color-mix(in_srgb,var(--c-accent2)_9%,transparent)] border-[color:color-mix(in_srgb,var(--c-accent2)_16%,transparent)]',
        accent: 'bg-[color:color-mix(in_srgb,var(--c-accent)_9%,transparent)] border-[color:color-mix(in_srgb,var(--c-accent)_16%,transparent)]',
    };
    const BADGE_ALL = 'text-[color:var(--c-success)] bg-[color:color-mix(in_srgb,var(--c-success)_12%,transparent)] border-[color:color-mix(in_srgb,var(--c-success)_30%,transparent)]';
    const BADGE_NONE = 'text-[color:var(--c-muted)] bg-[color:var(--c-surface-2)] border-[color:var(--c-border)]';
    const BADGE_SCOPE = 'text-[color:var(--c-accent2)] bg-[color:color-mix(in_srgb,var(--c-accent2)_10%,transparent)] border-[color:color-mix(in_srgb,var(--c-accent2)_28%,transparent)]';
    const BADGE = 'inline-flex items-center gap-1 h-6 px-2.5 rounded-full border text-[12px] font-semibold whitespace-nowrap';
    const selectClass = 'h-9 py-0 pl-3 pr-8 box-border border border-[color:var(--c-border)] rounded-[6px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none focus:border-[color:var(--c-accent)] cursor-pointer';
    const noCompanies = companies.length === 0;

    const card = (tone, icon, label, value) => (
        <div className={CARD_BOX}>
            <div className={`${CIRCLE} ${CIRCLE_TONE[tone]}`} aria-hidden="true" />
            <div className={`${TILE} ${TILE_TONE[tone]}`}>{icon}</div>
            <p className={CARD_LABEL}>{label}</p>
            <p className={CARD_VALUE}>{value}</p>
        </div>
    );

    return (
        <div className={pageClass(isCollapsed)}>
            <div className="flex items-start justify-between gap-4 flex-wrap mb-4">
                <div className="min-w-0">
                    <h2 className="m-0 mb-1.5">Managers</h2>
                    <p className="text-[12px] m-0 text-[color:var(--c-muted)]">
                        A manager looks after one company. Choose what the manager can open on the Assign page and, with the gear icon, which features they can use.
                    </p>
                </div>
                <div className="flex items-center gap-3 flex-wrap">
                    <select value={filterCompany} onChange={(e) => setFilterCompany(e.target.value)} aria-label="Filter by company" className={selectClass}>
                        <option value="">All Companies</option>
                        {companies.map((c) => (<option key={c._id} value={c._id}>{c.companyName}</option>))}
                    </select>
                    <button
                        type="button"
                        onClick={openCreate}
                        title="Add a manager"
                        className="inline-flex items-center justify-center gap-1.5 h-9 py-0 px-4 border-none rounded-[6px] bg-[color:var(--c-accent)] text-[color:var(--c-on-accent)] text-[14px] font-semibold font-[inherit] cursor-pointer [transition:background-color_0.15s] hover:bg-[color:var(--c-accent-hover)] focus-visible:[outline:2px_solid_var(--c-accent)] focus-visible:[outline-offset:2px]"
                    >
                        <PlusIcon />
                        New Manager
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-3 gap-4 mb-4 w-full max-[700px]:grid-cols-1">
                {card('danger', <UsersIcon />, 'Total Managers', managers.length)}
                {card('accent2', <BuildingIcon />, 'Companies', companies.length)}
                {card('accent', <BarsIcon />, 'Avg / Company', average)}
            </div>

            <div className="bg-[color:var(--c-surface)] border border-[color:var(--c-border)] overflow-hidden">
                <div className="p-3">
                    <div className="relative w-full max-w-[300px]">
                        <span className="absolute left-[10px] top-1/2 -translate-y-1/2 text-[color:var(--c-muted)] opacity-80 pointer-events-none"><SearchIcon /></span>
                        <input
                            type="search"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search managers..."
                            aria-label="Search managers"
                            className="block w-full h-9 py-0 pr-3 pl-[34px] m-0 box-border border border-[color:var(--c-border)] rounded-[6px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none focus:border-[color:var(--c-accent)]"
                        />
                    </div>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full min-w-[860px] border-collapse table-fixed">
                        <thead>
                            <tr>
                                <th className={thClass('w-[14%]')}>Name</th>
                                <th className={thClass('w-[21%]')}>Email</th>
                                <th className={thClass('w-[13%]')}>Company</th>
                                <th className={thClass('w-[16%]')}>Assign Access</th>
                                <th className={thClass('w-[24%]')}>Feature Scopes</th>
                                <th className={thClass('w-[12%]', 'text-right')}>Actions</th>
                            </tr>
                        </thead>
                        <tbody className="[&>tr:last-child>td]:border-b-0">
                            {shown.length === 0 && (
                                <tr>
                                    <td colSpan={6} className="text-[13px] align-middle text-center text-[color:var(--c-muted)] py-6 px-3">
                                        {loading
                                            ? 'Loading managers...'
                                            : managers.length === 0
                                                ? 'No managers yet - click "New Manager" to add your first one'
                                                : 'No manager matches your search'}
                                    </td>
                                </tr>
                            )}
                            {shown.map((m) => {
                                const features = Object.entries(m.featureScopes || {}).filter(([, list]) => list.length);
                                const access = ACCESS[m.assignAccess] || ACCESS.all;
                                return (
                                    <tr key={m._id} className="[transition:background-color_0.12s] hover:bg-[color:var(--c-surface-2)]">
                                        <td className={`${tdClass} font-semibold text-[color:var(--c-text)]`}>{m.fullName}</td>
                                        <td className={tdClass}>{m.email}</td>
                                        <td className={tdClass}>{m.companyName || '-'}</td>
                                        <td className={tdClass}>
                                            <span className={`${BADGE} ${m.assignAccess === 'none' ? BADGE_NONE : BADGE_ALL}`}>{access.badge}</span>
                                        </td>
                                        <td className={tdClass}>
                                            {features.length === 0
                                                ? <span className="text-[13px] text-[color:var(--c-muted)]">No scopes</span>
                                                : (
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {features.slice(0, 3).map(([key, list]) => (
                                                            <span key={key} className={`${BADGE} ${BADGE_SCOPE}`}>{scopeLabel(featureLabel(key), list.length)}</span>
                                                        ))}
                                                        {features.length > 3 && <span className={`${BADGE} ${BADGE_NONE}`} title={features.slice(3).map(([key]) => featureLabel(key)).join(', ')}>+{features.length - 3}</span>}
                                                    </div>
                                                )}
                                        </td>
                                        <td className={`${tdClass} text-right`}>
                                            <div className="flex items-center justify-end gap-1">
                                                <button type="button" className={`${ghostBtn} hover:text-[color:var(--c-accent)]`} onClick={() => openScopes(m)} title="Feature scopes" aria-label={`Feature scopes of ${m.fullName}`}><GearIcon /></button>
                                                <button type="button" className={`${ghostBtn} hover:text-[color:var(--c-accent)]`} onClick={() => startEdit(m)} title="Edit manager" aria-label={`Edit ${m.fullName}`}><EditIcon /></button>
                                                <button type="button" className={`${ghostBtn} hover:text-[color:var(--c-danger)]`} onClick={() => handleDelete(m)} title="Delete manager" aria-label={`Delete ${m.fullName}`}><TrashIcon /></button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>

            {showForm && (
                <Modal
                    title={isEdit ? 'Edit Manager' : 'New Manager'}
                    subtitle={isEdit ? 'Leave the password empty to keep the current one' : 'Create a manager and assign a company'}
                    onClose={closeForm}
                    maxWidth="640px"
                >
                    <form onSubmit={saveManager} className="grid grid-cols-2 max-[560px]:grid-cols-1 gap-4" noValidate>
                        <label className={labelClass}>
                            Full Name
                            <input className={inputClass('fullName')} type="text" required autoFocus maxLength={100} value={form.fullName} onChange={setField('fullName')} />
                            {errorText('fullName')}
                        </label>
                        <label className={labelClass}>
                            Email Address
                            <input className={inputClass('email')} type="email" required maxLength={200} autoComplete="off" value={form.email} onChange={setField('email')} />
                            {errorText('email')}
                        </label>
                        <label className={labelClass}>
                            Password
                            <input className={inputClass('password')} type="password" placeholder={isEdit ? 'New password (optional)' : 'Enter account password'} autoComplete="new-password" maxLength={200} value={form.password} onChange={setField('password')} />
                            {errorText('password')}
                        </label>
                        <label className={labelClass}>
                            Confirm Password
                            <input className={inputClass('confirmPassword')} type="password" placeholder="Confirm account password" autoComplete="new-password" maxLength={200} value={form.confirmPassword} onChange={setField('confirmPassword')} />
                            {errorText('confirmPassword')}
                        </label>
                        <label className={`${labelClass} col-span-2 max-[560px]:col-span-1`}>
                            Company Assignment
                            <select className={inputClass('companyId')} required value={form.companyId} onChange={setField('companyId')}>
                                <option value="">{noCompanies ? 'No companies yet' : 'Select company'}</option>
                                {companies.map((c) => (<option key={c._id} value={c._id}>{c.companyName}</option>))}
                            </select>
                            {errorText('companyId')}
                            {noCompanies && <span className="text-[12px] font-normal normal-case tracking-normal text-[color:var(--c-muted)]">Add a company on the Companies page first; it then appears in this list.</span>}
                        </label>
                        <div className="col-span-2 max-[560px]:col-span-1 flex flex-col gap-2 pt-3 border-t border-t-[color:var(--c-border)]">
                            <div className="flex items-center justify-between gap-3 flex-wrap">
                                <span className="inline-flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.06em] text-[color:var(--c-text)]">
                                    <span className="text-[color:var(--c-accent2)]"><ShieldIcon /></span>
                                    Assign Page Permissions
                                </span>
                                <span className="text-[12px] text-[color:var(--c-muted)]">Controls component assignment scope in manager persona</span>
                            </div>
                            <select className={inputClass('assignAccess')} value={form.assignAccess} onChange={setField('assignAccess')} aria-label="Assign page permissions">
                                {catalog.assignAccess.filter((k) => ACCESS[k]).map((k) => (<option key={k} value={k}>{ACCESS[k].option}</option>))}
                            </select>
                            {errorText('assignAccess')}
                        </div>
                        <div className="col-span-2 max-[560px]:col-span-1 flex justify-end gap-3 mt-1.5 max-[420px]:flex-col-reverse max-[420px]:[&>button]:w-full">
                            <button type="button" onClick={closeForm} disabled={saving} className={`${MODAL_BTN} ${MODAL_BTN_CANCEL}`}>Cancel</button>
                            <button type="submit" disabled={saving || noCompanies} className={`${MODAL_BTN} ${MODAL_BTN_PRIMARY} ${saving || noCompanies ? 'opacity-[0.6] cursor-not-allowed' : ''}`}>{saving ? 'Saving...' : 'Save'}</button>
                        </div>
                    </form>
                </Modal>
            )}

            {scopesManager && (
                <Modal title="Feature Scopes" subtitle={`${scopesManager.fullName} - ${scopesManager.email}`} onClose={closeScopes} maxWidth="680px">
                    <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
                        <p className="m-0 text-[12px] text-[color:var(--c-muted)]">Choose what this manager can do on each page.</p>
                        <div className="flex gap-2">
                            <button type="button" onClick={() => setEveryFeature(true)} className="h-7 px-2.5 rounded-[6px] border border-[color:var(--c-border-strong)] bg-[color:var(--c-surface)] text-[12px] font-semibold text-[color:var(--c-text-2)] cursor-pointer hover:bg-[color:var(--c-surface-2)]">Select all</button>
                            <button type="button" onClick={() => setEveryFeature(false)} className="h-7 px-2.5 rounded-[6px] border border-[color:var(--c-border-strong)] bg-[color:var(--c-surface)] text-[12px] font-semibold text-[color:var(--c-text-2)] cursor-pointer hover:bg-[color:var(--c-surface-2)]">Clear</button>
                        </div>
                    </div>
                    <div className="max-h-[55dvh] overflow-y-auto border border-[color:var(--c-border)] rounded-[8px] divide-y divide-[color:var(--c-border)]">
                        {catalog.features.map((f) => {
                            const chosen = scopesDraft[f.key] || [];
                            return (
                                <div key={f.key} className="grid grid-cols-[150px_1fr] max-[560px]:grid-cols-1 gap-x-3 gap-y-1.5 items-center py-2 px-3">
                                    <label className="inline-flex items-center gap-2 text-[13px] font-semibold text-[color:var(--c-text)] cursor-pointer">
                                        <input type="checkbox" checked={chosen.length === allActions.length} onChange={() => toggleFeature(f.key)} className="w-4 h-4 cursor-pointer accent-[color:var(--c-accent)]" aria-label={`All scopes of ${f.label}`} />
                                        {f.label}
                                    </label>
                                    <div className="flex flex-wrap gap-1.5">
                                        {catalog.actions.map((a) => {
                                            const on = chosen.includes(a.key);
                                            return (
                                                <button
                                                    key={a.key}
                                                    type="button"
                                                    aria-pressed={on}
                                                    onClick={() => toggleScope(f.key, a.key)}
                                                    className={`h-7 px-2.5 rounded-full border text-[12px] font-semibold cursor-pointer [transition:background-color_0.12s,_color_0.12s] ${on ? 'text-[color:var(--c-on-accent)] bg-[color:var(--c-accent)] border-[color:var(--c-accent)]' : 'text-[color:var(--c-text-2)] bg-[color:var(--c-surface)] border-[color:var(--c-border-strong)] hover:bg-[color:var(--c-surface-2)]'}`}
                                                >
                                                    {a.label}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                    <div className="flex justify-end gap-3 mt-4 max-[420px]:flex-col-reverse max-[420px]:[&>button]:w-full">
                        <button type="button" onClick={closeScopes} disabled={saving} className={`${MODAL_BTN} ${MODAL_BTN_CANCEL}`}>Cancel</button>
                        <button type="button" onClick={saveScopes} disabled={saving} className={`${MODAL_BTN} ${MODAL_BTN_PRIMARY} ${saving ? 'opacity-[0.6] cursor-not-allowed' : ''}`}>{saving ? 'Saving...' : 'Save'}</button>
                    </div>
                </Modal>
            )}
        </div>
    );
}
