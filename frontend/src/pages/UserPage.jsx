import { useEffect, useRef, useState } from 'react';
import { toast } from '../utils/toast';
import { confirmDialog } from '../utils/confirm';
import { asList } from '../utils/ids';
import Modal from '../components/common/Modal';
import { MODAL_BTN, MODAL_BTN_CANCEL, MODAL_BTN_PRIMARY } from '../components/common/modalClasses';
import { pageClass } from '../utils/layout';

const EMPTY_FORM = { fullName: '', email: '', password: '', confirmPassword: '', companyId: '', managerIds: [], addressLabel: '', address: '' };

const iconProps = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const PlusIcon = () => (<svg {...iconProps}><path d="M12 5v14" /><path d="M5 12h14" /></svg>);
const SearchIcon = () => (<svg {...iconProps}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>);
const EditIcon = () => (<svg {...iconProps}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>);
const TrashIcon = () => (<svg {...iconProps}><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /></svg>);
const ChevronIcon = () => (<svg {...iconProps} width={14} height={14}><path d="m6 9 6 6 6-6" /></svg>);
const UserIcon = () => (<svg {...iconProps} width={20} height={20}><circle cx="12" cy="8" r="3.5" /><path d="M5 20a7 7 0 0 1 14 0" /></svg>);
const BuildingIcon = () => (<svg {...iconProps} width={20} height={20}><path d="M4 21V4a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v17" /><path d="M15 9h4a1 1 0 0 1 1 1v11" /><path d="M2 21h20" /><path d="M8 7h3" /><path d="M8 11h3" /><path d="M8 15h3" /></svg>);
const PinIcon = () => (<svg {...iconProps} width={20} height={20}><path d="M12 21s7-5.6 7-11a7 7 0 0 0-14 0c0 5.4 7 11 7 11Z" /><circle cx="12" cy="10" r="2.5" /></svg>);

// Pick several managers from a list. The list opens under the field (not floating), so the pop-up never clips it.
function ManagerPicker({ options, value, onChange, disabled, placeholder, invalid }) {
    const [open, setOpen] = useState(false);
    const box = useRef(null);
    useEffect(() => {
        if (!open) return undefined;
        const away = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
        document.addEventListener('mousedown', away);
        return () => document.removeEventListener('mousedown', away);
    }, [open]);

    const chosen = options.filter((o) => value.includes(o._id));
    const toggle = (id) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
    const border = invalid ? 'border-[color:var(--c-danger)]' : 'border-[color:var(--c-border-strong)]';

    return (
        <div
            ref={box}
            onKeyDown={(e) => { if (open && e.key === 'Escape') { e.stopPropagation(); setOpen(false); } }}   // Esc closes the list, not the pop-up
        >
            <button
                type="button"
                disabled={disabled}
                aria-haspopup="listbox"
                aria-expanded={open}
                onClick={() => setOpen((o) => !o)}
                className={`flex items-center justify-between gap-2 w-full min-h-9.5 py-1 px-2.5 box-border border ${border} rounded-[6px] bg-[color:var(--c-surface)] text-left font-[inherit] ${disabled ? 'opacity-[0.6] cursor-not-allowed' : 'cursor-pointer'} focus-visible:[outline:2px_solid_var(--c-accent)]`}
            >
                {chosen.length === 0
                    ? <span className="text-[13px] font-semibold normal-case tracking-normal text-[color:var(--c-muted)]">{placeholder}</span>
                    : (
                        <span className="flex flex-wrap gap-1">
                            {chosen.map((o) => (<span key={o._id} className="inline-flex items-center h-6 px-2 rounded-full bg-[color:var(--c-surface-2)] border border-[color:var(--c-border)] text-[12px] font-semibold normal-case tracking-normal text-[color:var(--c-text)]">{o.fullName}</span>))}
                        </span>
                    )}
                <span className="shrink-0 text-[color:var(--c-muted)]"><ChevronIcon /></span>
            </button>
            {open && (
                <div role="listbox" aria-multiselectable="true" className="mt-1 max-h-[170px] overflow-y-auto border border-[color:var(--c-border)] rounded-[6px] bg-[color:var(--c-surface)]">
                    {options.map((o) => (
                        <label key={o._id} className="flex items-center gap-2 py-2 px-3 text-[13px] font-semibold normal-case tracking-normal text-[color:var(--c-text)] cursor-pointer hover:bg-[color:var(--c-surface-2)]">
                            <input type="checkbox" checked={value.includes(o._id)} onChange={() => toggle(o._id)} className="w-4 h-4 cursor-pointer accent-[color:var(--c-accent)]" />
                            <span className="min-w-0 [overflow-wrap:anywhere]">{o.fullName}</span>
                            <span className="ml-auto text-[12px] font-normal text-[color:var(--c-muted)] [overflow-wrap:anywhere]">{o.email}</span>
                        </label>
                    ))}
                </div>
            )}
        </div>
    );
}

// Users Page Component - the user list. "+ New User" and the pencil icon of a row open the same pop-up window (create / edit).
export default function UserPage({ isCollapsed }) {
    const [users, setUsers] = useState([]);
    const [companies, setCompanies] = useState([]);
    const [managers, setManagers] = useState([]);          // all managers; the form offers the ones of the chosen company
    const [loading, setLoading] = useState(true);
    const [filterCompany, setFilterCompany] = useState('');   // '' = All Companies
    const [search, setSearch] = useState('');
    const [showForm, setShowForm] = useState(false);
    const [editingId, setEditingId] = useState(null);      // null = adding a new user
    const [form, setForm] = useState(EMPTY_FORM);
    const [fieldError, setFieldError] = useState({ field: '', message: '' });
    const [saving, setSaving] = useState(false);
    const alive = useRef(true);
    useEffect(() => () => { alive.current = false; }, []);

    const getJson = async (url) => {
        const response = await fetch(url, { cache: 'no-store' });
        const data = await response.json().catch(() => null);
        return { ok: response.ok, data };
    };

    const fetchUsers = async () => {
        try {
            const { ok, data } = await getJson('/api/users');
            if (alive.current) setUsers(ok ? asList(data) : []);
            if (!ok) toast.error((data && data.error) || 'Failed to load users');
        } catch (error) {
            console.error('Error fetching users:', error);
            toast.error('Failed to connect to server');
        } finally {
            if (alive.current) setLoading(false);
        }
    };
    const fetchSide = async () => {   // the companies and managers of the form
        try {
            const [c, m] = await Promise.all([getJson('/api/companies'), getJson('/api/managers')]);
            if (!alive.current) return;
            setCompanies(c.ok ? asList(c.data) : []);
            setManagers(m.ok ? asList(m.data) : []);
        } catch (error) {
            console.error('Error fetching companies / managers:', error);
        }
    };
    useEffect(() => { fetchUsers(); fetchSide(); }, []);

    const isEdit = editingId !== null;
    const setField = (field) => (e) => {
        if (fieldError.field === field) setFieldError({ field: '', message: '' });
        setForm((prev) => ({ ...prev, [field]: e.target.value }));
    };
    // a new company: only the managers of that company stay chosen
    const setCompany = (e) => {
        const companyId = e.target.value;
        if (fieldError.field === 'companyId' || fieldError.field === 'managerIds') setFieldError({ field: '', message: '' });
        setForm((prev) => ({ ...prev, companyId, managerIds: prev.managerIds.filter((id) => managers.some((m) => m._id === id && m.companyId === companyId)) }));
    };
    const setManagerIds = (managerIds) => {
        if (fieldError.field === 'managerIds') setFieldError({ field: '', message: '' });
        setForm((prev) => ({ ...prev, managerIds }));
    };

    const openCreate = () => {
        setEditingId(null);
        setForm({ ...EMPTY_FORM, companyId: filterCompany || (companies[0] ? companies[0]._id : '') });
        setFieldError({ field: '', message: '' });
        setShowForm(true);
        fetchSide();   // a company or manager that was added a moment ago
    };
    const startEdit = (user) => {
        setForm({ ...EMPTY_FORM, fullName: user.fullName || '', email: user.email || '', companyId: user.companyId || '', managerIds: user.managerIds || [], addressLabel: user.addressLabel || '', address: user.address || '' });
        setEditingId(user._id);
        setFieldError({ field: '', message: '' });
        setShowForm(true);
        fetchSide();
    };
    const closeForm = () => {
        if (saving) return;
        setShowForm(false);
        setEditingId(null);
        setForm(EMPTY_FORM);
    };

    const problem = (field, message) => { setFieldError({ field, message }); toast.warning(message); };

    const saveUser = async (e) => {
        e.preventDefault();
        if (saving) return;
        if (!form.fullName.trim()) return problem('fullName', 'Enter the full name');
        if (!form.email.trim()) return problem('email', 'Enter the email address');
        if (!isEdit && !form.password) return problem('password', 'Enter a password');
        if (form.password && form.password.length < 8) return problem('password', 'Password must be at least 8 characters');
        if (form.password !== form.confirmPassword) return problem('confirmPassword', 'The two passwords do not match');
        if (!form.companyId) return problem('companyId', 'Select a company');
        if (!form.addressLabel.trim()) return problem('addressLabel', 'Enter the address label');
        if (!form.address.trim()) return problem('address', 'Enter the address');
        setSaving(true);
        try {
            const response = await fetch(isEdit ? `/api/users/${editingId}` : '/api/users', {
                method: isEdit ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    fullName: form.fullName.trim(),
                    email: form.email.trim(),
                    password: form.password,
                    companyId: form.companyId,
                    managerIds: form.managerIds,
                    addressLabel: form.addressLabel.trim(),
                    address: form.address.trim(),
                }),
            });
            const result = await response.json().catch(() => ({}));
            if (response.ok) {
                toast.success(isEdit ? 'User updated successfully!' : 'User created successfully!');
                await fetchUsers();
                setShowForm(false);
                setEditingId(null);
                setForm(EMPTY_FORM);
            } else {
                if (result.field) setFieldError({ field: result.field, message: result.error });
                toast.error(result.error || 'Failed to save user');
            }
        } catch (error) {
            console.error('Error saving user:', error);
            toast.error('Failed to connect to server');
        } finally {
            if (alive.current) setSaving(false);
        }
    };

    const handleDelete = async (user) => {
        const ok = await confirmDialog({
            title: 'Delete user?',
            message: `"${user.fullName}" (${user.email}) will be removed.`,
            confirmText: 'Delete',
        });
        if (!ok) return;
        try {
            const response = await fetch(`/api/users/${user._id}`, { method: 'DELETE' });
            const result = await response.json().catch(() => ({}));
            if (response.ok) toast.success('User deleted successfully!');
            else toast.error(result.error || 'Failed to delete user');
            fetchUsers();
        } catch (error) {
            console.error('Error deleting user:', error);
            toast.error('Failed to connect to server');
        }
    };

    // ── list shown (company filter + search) and the numbers of the cards ──
    const term = search.trim().toLowerCase();
    const shown = users.filter((u) => (!filterCompany || u.companyId === filterCompany)
        && (!term || [u.fullName, u.email, u.companyName, u.addressLabel, u.address, ...(u.managers || []).map((m) => m.fullName)]
            .some((v) => String(v || '').toLowerCase().includes(term))));
    const locations = new Set(users.map((u) => `${String(u.addressLabel || '').toLowerCase()}|${String(u.address || '').toLowerCase()}`)).size;
    const formManagers = managers.filter((m) => m.companyId === form.companyId);
    const noCompanies = companies.length === 0;

    // ── styles (same compact look as the Companies and Managers pages) ──
    const thClass = (width, align = 'text-left') => `${width} ${align} h-[40px] py-0 pl-4 pr-4 bg-[color:var(--c-surface-2)] text-[color:var(--c-text-2)] text-[12px] font-bold uppercase tracking-[0.06em] border-b border-b-[color:var(--c-border)]`;
    const tdClass = 'h-[52px] py-0 pl-4 pr-4 border-b border-b-[color:var(--c-border)] text-[14px] leading-[1.4] text-[color:var(--c-text-2)] align-middle [overflow-wrap:anywhere]';
    const fieldClass = 'block w-full h-9.5 py-0 px-2.5 m-0 box-border border border-[color:var(--c-border-strong)] rounded-[6px] text-[14px] font-[inherit] normal-case tracking-normal font-normal text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none focus:border-[color:var(--c-accent)]';
    const fieldErrorClass = fieldClass.replace('border-[color:var(--c-border-strong)]', 'border-[color:var(--c-danger)]');
    const inputClass = (field) => (fieldError.field === field ? fieldErrorClass : fieldClass);
    const labelClass = 'flex flex-col gap-1.5 text-[12px] font-bold uppercase tracking-[0.06em] text-[color:var(--c-text-2)]';
    const errorText = (field) => (fieldError.field === field ? <span role="alert" className="text-[12px] font-semibold normal-case tracking-normal text-[color:var(--c-danger)]">{fieldError.message}</span> : null);
    const required = <span className="text-[color:var(--c-danger)]" aria-hidden="true"> *</span>;
    const ghostBtn = 'w-8 h-8 p-0 inline-flex items-center justify-center border-none rounded-[6px] bg-transparent text-[color:var(--c-muted)] opacity-80 cursor-pointer [transition:background-color_0.15s,_color_0.15s,_opacity_0.15s] hover:opacity-100 hover:bg-[color:var(--c-surface-2)]';
    const selectClass = 'h-9 py-0 pl-3 pr-8 box-border border border-[color:var(--c-border)] rounded-[6px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none focus:border-[color:var(--c-accent)] cursor-pointer';
    const CARD_BOX = 'relative overflow-hidden box-border h-[72px] min-w-0 flex items-center justify-between gap-3 px-5 rounded-[10px] bg-[color:var(--c-surface)] border border-[color:var(--c-border)] [box-shadow:0_1px_3px_rgba(15,23,42,0.1)]';
    const CIRCLE = 'absolute -top-[40px] -right-[40px] w-[80px] h-[80px] rounded-full border';
    const TILE = 'relative shrink-0 w-[40px] h-[40px] inline-flex items-center justify-center rounded-[10px] border';
    const CARD_LABEL = 'relative m-0 text-[11px] leading-4 font-bold uppercase tracking-[0.06em] text-[color:var(--c-muted)] flex-1 min-w-0';
    const CARD_VALUE = 'relative m-0 text-[24px] leading-6 font-bold text-[color:var(--c-text)] shrink-0';
    // full class names on purpose: Tailwind only creates the classes it can read in the source
    const TILE_TONE = {
        success: 'text-[color:var(--c-success)] bg-[color:color-mix(in_srgb,var(--c-success)_11%,transparent)] border-[color:color-mix(in_srgb,var(--c-success)_26%,transparent)]',
        accent2: 'text-[color:var(--c-accent2)] bg-[color:color-mix(in_srgb,var(--c-accent2)_11%,transparent)] border-[color:color-mix(in_srgb,var(--c-accent2)_26%,transparent)]',
        warning: 'text-[color:var(--c-warning)] bg-[color:color-mix(in_srgb,var(--c-warning)_11%,transparent)] border-[color:color-mix(in_srgb,var(--c-warning)_26%,transparent)]',
    };
    const CIRCLE_TONE = {
        success: 'bg-[color:color-mix(in_srgb,var(--c-success)_9%,transparent)] border-[color:color-mix(in_srgb,var(--c-success)_16%,transparent)]',
        accent2: 'bg-[color:color-mix(in_srgb,var(--c-accent2)_9%,transparent)] border-[color:color-mix(in_srgb,var(--c-accent2)_16%,transparent)]',
        warning: 'bg-[color:color-mix(in_srgb,var(--c-warning)_9%,transparent)] border-[color:color-mix(in_srgb,var(--c-warning)_16%,transparent)]',
    };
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
                    <h2 className="m-0 mb-1.5">Users</h2>
                    <p className="text-[12px] m-0 text-[color:var(--c-muted)]">
                        A user belongs to one company, has an address, and can report to one or more managers of that company.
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
                        title="Add a user"
                        className="inline-flex items-center justify-center gap-1.5 h-9 py-0 px-4 border-none rounded-[6px] bg-[color:var(--c-accent)] text-[color:var(--c-on-accent)] text-[14px] font-semibold font-[inherit] cursor-pointer [transition:background-color_0.15s] hover:bg-[color:var(--c-accent-hover)] focus-visible:[outline:2px_solid_var(--c-accent)] focus-visible:[outline-offset:2px]"
                    >
                        <PlusIcon />
                        New User
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-3 gap-4 mb-4 w-full max-[700px]:grid-cols-1">
                {card('success', <UserIcon />, 'Total Users', users.length)}
                {card('accent2', <BuildingIcon />, 'Companies', companies.length)}
                {card('warning', <PinIcon />, 'Locations', locations)}
            </div>

            <div className="bg-[color:var(--c-surface)] border border-[color:var(--c-border)] overflow-hidden">
                <div className="p-3">
                    <div className="relative w-full max-w-[300px]">
                        <span className="absolute left-[10px] top-1/2 -translate-y-1/2 text-[color:var(--c-muted)] opacity-80 pointer-events-none"><SearchIcon /></span>
                        <input
                            type="search"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search users..."
                            aria-label="Search users"
                            className="block w-full h-9 py-0 pr-3 pl-[34px] m-0 box-border border border-[color:var(--c-border)] rounded-[6px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none focus:border-[color:var(--c-accent)]"
                        />
                    </div>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full min-w-[900px] border-collapse table-fixed">
                        <thead>
                            <tr>
                                <th className={thClass('w-[13%]')}>Name</th>
                                <th className={thClass('w-[21%]')}>Email</th>
                                <th className={thClass('w-[13%]')}>Company</th>
                                <th className={thClass('w-[15%]')}>Manager</th>
                                <th className={thClass('w-[11%]')}>Label</th>
                                <th className={thClass('w-[17%]')}>Address</th>
                                <th className={thClass('w-[10%]', 'text-right')}>Actions</th>
                            </tr>
                        </thead>
                        <tbody className="[&>tr:last-child>td]:border-b-0">
                            {shown.length === 0 && (
                                <tr>
                                    <td colSpan={7} className="text-[13px] align-middle text-center text-[color:var(--c-muted)] py-6 px-3">
                                        {loading
                                            ? 'Loading users...'
                                            : users.length === 0
                                                ? 'No users yet - click "New User" to add your first one'
                                                : 'No user matches your search'}
                                    </td>
                                </tr>
                            )}
                            {shown.map((u) => (
                                <tr key={u._id} className="[transition:background-color_0.12s] hover:bg-[color:var(--c-surface-2)]">
                                    <td className={`${tdClass} font-semibold text-[color:var(--c-text)]`}>{u.fullName}</td>
                                    <td className={tdClass}>{u.email}</td>
                                    <td className={tdClass}>{u.companyName || '-'}</td>
                                    <td className={`${tdClass} font-semibold text-[color:var(--c-text)]`}>{(u.managers || []).length ? u.managers.map((m) => m.fullName).join(', ') : <span className="font-normal text-[color:var(--c-muted)]">-</span>}</td>
                                    <td className={`${tdClass} font-semibold text-[color:var(--c-text)]`}>{u.addressLabel}</td>
                                    <td className={`${tdClass} text-[color:var(--c-muted)]`}>{u.address}</td>
                                    <td className={`${tdClass} text-right`}>
                                        <div className="flex items-center justify-end gap-1">
                                            <button type="button" className={`${ghostBtn} hover:text-[color:var(--c-accent)]`} onClick={() => startEdit(u)} title="Edit user" aria-label={`Edit ${u.fullName}`}><EditIcon /></button>
                                            <button type="button" className={`${ghostBtn} hover:text-[color:var(--c-danger)]`} onClick={() => handleDelete(u)} title="Delete user" aria-label={`Delete ${u.fullName}`}><TrashIcon /></button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            {showForm && (
                <Modal
                    title={isEdit ? 'Edit User' : 'New User'}
                    subtitle={isEdit ? 'Leave the password empty to keep the current one' : 'Create a user and assign a company'}
                    onClose={closeForm}
                    maxWidth="640px"
                >
                    <form onSubmit={saveUser} className="grid grid-cols-2 max-[560px]:grid-cols-1 gap-4" noValidate>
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
                        <label className={labelClass}>
                            Company
                            <select className={inputClass('companyId')} required value={form.companyId} onChange={setCompany}>
                                <option value="">{noCompanies ? 'No companies yet' : 'Select company'}</option>
                                {companies.map((c) => (<option key={c._id} value={c._id}>{c.companyName}</option>))}
                            </select>
                            {errorText('companyId')}
                            {noCompanies && <span className="text-[12px] font-normal normal-case tracking-normal text-[color:var(--c-muted)]">Add a company on the Companies page first.</span>}
                        </label>
                        <div className={labelClass}>
                            Managers
                            <ManagerPicker
                                options={formManagers}
                                value={form.managerIds}
                                onChange={setManagerIds}
                                disabled={!form.companyId || formManagers.length === 0}
                                placeholder={!form.companyId ? 'Select a company first' : formManagers.length === 0 ? 'No managers in this company' : 'Select reporting managers'}
                                invalid={fieldError.field === 'managerIds'}
                            />
                            {errorText('managerIds')}
                        </div>
                        <label className={labelClass}>
                            <span>Address Label{required}</span>
                            <input className={inputClass('addressLabel')} type="text" required maxLength={100} placeholder="e.g. Line 1 - Generator" value={form.addressLabel} onChange={setField('addressLabel')} />
                            {errorText('addressLabel')}
                        </label>
                        <label className={labelClass}>
                            <span>Address{required}</span>
                            <input className={inputClass('address')} type="text" required maxLength={300} placeholder="Enter physical address or location" value={form.address} onChange={setField('address')} />
                            {errorText('address')}
                        </label>
                        <div className="col-span-2 max-[560px]:col-span-1 flex justify-end gap-3 mt-1.5 max-[420px]:flex-col-reverse max-[420px]:[&>button]:w-full">
                            <button type="button" onClick={closeForm} disabled={saving} className={`${MODAL_BTN} ${MODAL_BTN_CANCEL}`}>Cancel</button>
                            <button type="submit" disabled={saving || noCompanies} className={`${MODAL_BTN} ${MODAL_BTN_PRIMARY} ${saving || noCompanies ? 'opacity-[0.6] cursor-not-allowed' : ''}`}>{saving ? 'Saving...' : 'Save'}</button>
                        </div>
                    </form>
                </Modal>
            )}
        </div>
    );
}
