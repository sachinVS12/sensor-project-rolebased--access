import { useEffect, useState } from 'react';
import { forgetList } from '../utils/listCache';
import { toast } from '../utils/toast';
import { navigate } from '../hooks/useRoute';
import { PAGE_PATHS } from '../utils/routes';
import { pageClass } from '../utils/layout';
import { HELP, MAX_PREFIXES, MAX_TAGS, emptyTenantForm, formFromTenant, tenantPayload, validateTenantForm } from '../utils/tenants';

// Add tenant / Edit tenant page (/admin/network/tenant/new and /admin/network/tenant/<id>), the same fields as the tenant page of ChirpStack:
//   General         name, description, three switches (can have gateways, gateways are private for uplink / downlink), max gateway / device count
//   Tags            key and value pairs
//   DevAddr prefixes   parts of the DevAddr pool for this tenant's devices, e.g. 0000ff00/24
// Saved to ChirpStack with POST / PUT /api/tenants.
const TENANTS_URL = '/api/tenants';
const TABS = [
    { key: 'general', label: 'General' },
    { key: 'tags', label: 'Tags' },
    { key: 'prefixes', label: 'DevAddr prefixes' },
];

const FIELD = 'block w-full h-10 py-0 px-3 m-0 box-border border border-[color:var(--c-border-strong)] rounded-[6px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none focus:border-[color:var(--c-accent2)]';
const LABEL = 'flex items-center gap-1.5 mb-1.5 text-[14px] font-semibold text-[color:var(--c-text)]';
const SMALL_BTN = 'inline-flex items-center justify-center gap-1.5 h-9 py-0 px-4 font-[inherit] text-[13px] font-semibold text-[color:var(--c-accent2)] bg-[color:var(--c-surface)] border border-[color:var(--c-accent2)] rounded-[6px] cursor-pointer';
const CARD = 'bg-[color:var(--c-surface)] rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)] overflow-hidden';

const iconProps = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const PlusIcon = () => (<svg {...iconProps}><path d="M12 5v14" /><path d="M5 12h14" /></svg>);
const TrashIcon = () => (<svg {...iconProps}><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /></svg>);

// the (?) behind a label: the text shows when the mouse rests on it, and on a touch screen when it is tapped
function HelpTip({ text, label }) {
    return (
        <button
            type="button"
            title={text}
            aria-label={`Help: ${label}. ${text}`}
            onClick={() => toast.info(text)}
            className="inline-flex items-center justify-center w-4 h-4 p-0 rounded-full border border-[color:var(--c-muted)] text-[color:var(--c-muted)] bg-transparent text-[11px] font-bold leading-none cursor-help"
        >?</button>
    );
}

// an on / off switch
function Toggle({ id, checked, onChange, labelledBy }) {
    return (
        <button
            id={id}
            type="button"
            role="switch"
            aria-checked={checked}
            aria-labelledby={labelledBy}
            onClick={() => onChange(!checked)}
            className={`relative inline-flex items-center shrink-0 w-11 h-6 p-0 rounded-full border-none cursor-pointer [transition:background-color_0.15s] ${checked ? 'bg-[color:var(--c-accent)]' : 'bg-[color:var(--c-border-strong)]'}`}
        >
            <span className={`absolute left-[3px] top-[3px] w-[18px] h-[18px] rounded-full bg-[color:var(--c-on-accent)] [box-shadow:0_1px_3px_rgba(0,0,0,0.3)] [transition:transform_0.15s] ${checked ? 'translate-x-5' : 'translate-x-0'}`} />
        </button>
    );
}

export default function TenantFormPage({ tenantId, isCollapsed }) {
    const isEdit = !!tenantId && tenantId !== 'new';
    const [tab, setTab] = useState('general');
    const [form, setForm] = useState(emptyTenantForm);
    const [loading, setLoading] = useState(isEdit);
    const [saving, setSaving] = useState(false);

    const backToList = () => navigate(PAGE_PATHS.network);

    // Edit: the tenant is read from ChirpStack and fills the form
    useEffect(() => {
        if (!isEdit) return undefined;
        let alive = true;
        (async () => {
            try {
                const res = await fetch(`${TENANTS_URL}/${tenantId}`);
                const data = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(data.error || 'Failed to load tenant');
                if (alive) { setForm(formFromTenant(data)); setLoading(false); }
            } catch (err) {
                if (!alive) return;
                toast.error(err.message);
                navigate(PAGE_PATHS.network, { replace: true });
            }
        })();
        return () => { alive = false; };
    }, [isEdit, tenantId]);

    const set = (field, value) => setForm((f) => ({ ...f, [field]: value }));
    const setNumber = (field) => (e) => set(field, e.target.value.replace(/[^0-9]/g, ''));

    const setTag = (i, part) => (e) => setForm((f) => ({ ...f, tags: f.tags.map((t, n) => (n === i ? { ...t, [part]: e.target.value } : t)) }));
    const addTag = () => setForm((f) => (f.tags.length >= MAX_TAGS ? f : { ...f, tags: [...f.tags, { key: '', value: '' }] }));
    const removeTag = (i) => setForm((f) => ({ ...f, tags: f.tags.filter((_, n) => n !== i) }));

    const setPrefix = (i) => (e) => setForm((f) => ({ ...f, devAddrPrefixes: f.devAddrPrefixes.map((p, n) => (n === i ? e.target.value : p)) }));
    const addPrefix = () => setForm((f) => (f.devAddrPrefixes.length >= MAX_PREFIXES ? f : { ...f, devAddrPrefixes: [...f.devAddrPrefixes, ''] }));
    const removePrefix = (i) => setForm((f) => ({ ...f, devAddrPrefixes: f.devAddrPrefixes.filter((_, n) => n !== i) }));

    const submit = async (e) => {
        e.preventDefault();
        if (saving) return;
        const { problem, tab: where } = validateTenantForm(form);
        if (problem) { setTab(where); toast.error(problem); return; }   // the tab with the problem opens
        setSaving(true);
        try {
            const res = await fetch(isEdit ? `${TENANTS_URL}/${tenantId}` : TENANTS_URL, {
                method: isEdit ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(tenantPayload(form))
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || `Failed to ${isEdit ? 'update' : 'create'} tenant`);
            toast.success(`Tenant "${data.name}" ${isEdit ? 'updated' : 'created'} in ChirpStack.`);
            forgetList(TENANTS_URL);   // the list changed: never show the old one
            navigate(PAGE_PATHS.network);
        } catch (err) {
            toast.error(err.message);
            setSaving(false);
        }
    };

    const generalTab = (
        <div className="flex flex-col gap-6">
            <div>
                <label className={LABEL} htmlFor="tn-name"><span className="text-[color:var(--c-danger)]" aria-hidden="true">*</span>Name</label>
                <input id="tn-name" className={FIELD} type="text" maxLength={100} autoFocus={!isEdit} required value={form.name} onChange={(e) => set('name', e.target.value)} />
            </div>

            <div>
                <label className={LABEL} htmlFor="tn-desc">Description</label>
                <textarea id="tn-desc" rows={3} maxLength={500} className={`${FIELD} h-auto py-2 resize-y`} value={form.description} onChange={(e) => set('description', e.target.value)} />
            </div>

            <div className="grid grid-cols-3 max-[720px]:grid-cols-1 gap-x-6 gap-y-5">
                {[
                    ['canHaveGateways', 'Tenant can have gateways'],
                    ['privateGatewaysUp', 'Gateways are private (uplink)'],
                    ['privateGatewaysDown', 'Gateways are private (downlink)'],
                ].map(([field, label]) => (
                    <div key={field}>
                        <div className={LABEL} id={`tn-${field}-label`}>{label}<HelpTip text={HELP[field]} label={label} /></div>
                        <Toggle id={`tn-${field}`} checked={form[field]} onChange={(v) => set(field, v)} labelledBy={`tn-${field}-label`} />
                    </div>
                ))}
            </div>

            <div className="grid grid-cols-3 max-[720px]:grid-cols-1 gap-x-6 gap-y-5">
                <div>
                    <label className={LABEL} htmlFor="tn-maxgw">Max. gateway count<HelpTip text={HELP.maxGatewayCount} label="Max. gateway count" /></label>
                    <input id="tn-maxgw" className={`${FIELD} w-40 max-[720px]:w-full`} type="text" inputMode="numeric" maxLength={7} value={form.maxGatewayCount} onChange={setNumber('maxGatewayCount')} />
                </div>
                <div>
                    <label className={LABEL} htmlFor="tn-maxdev"><span className="text-[color:var(--c-danger)]" aria-hidden="true">*</span>Max. device count<HelpTip text={HELP.maxDeviceCount} label="Max. device count" /></label>
                    <input id="tn-maxdev" className={`${FIELD} w-40 max-[720px]:w-full`} type="text" inputMode="numeric" maxLength={7} required value={form.maxDeviceCount} onChange={setNumber('maxDeviceCount')} />
                </div>
            </div>
        </div>
    );

    const tagsTab = (
        <div>
            <p className="mt-0 mx-0 mb-4 text-[13px] text-[color:var(--c-muted)] flex items-center gap-1.5">{HELP.tags}</p>
            {form.tags.length === 0 && <p className="mt-0 mx-0 mb-4 text-[14px] text-[color:var(--c-muted)]">No tags yet.</p>}
            <div className="flex flex-col gap-3 mb-4">
                {form.tags.map((t, i) => (
                    <div key={i} className="grid [grid-template-columns:1fr_1fr_auto] max-[560px]:[grid-template-columns:1fr_auto] gap-3 items-center">
                        <input className={FIELD} type="text" placeholder="Key" aria-label={`Tag ${i + 1} key`} maxLength={100} value={t.key} onChange={setTag(i, 'key')} />
                        <input className={`${FIELD} max-[560px]:col-start-1 max-[560px]:row-start-2`} type="text" placeholder="Value" aria-label={`Tag ${i + 1} value`} maxLength={200} value={t.value} onChange={setTag(i, 'value')} />
                        <button type="button" onClick={() => removeTag(i)} title="Remove tag" aria-label={`Remove tag ${i + 1}`} className="w-9 h-9 p-0 inline-flex items-center justify-center border-none rounded-[6px] text-white bg-[#e74c3c] cursor-pointer max-[560px]:row-span-2"><TrashIcon /></button>
                    </div>
                ))}
            </div>
            <button type="button" onClick={addTag} disabled={form.tags.length >= MAX_TAGS} className={`${SMALL_BTN} disabled:opacity-[0.5] disabled:cursor-not-allowed`}><PlusIcon />Add tag</button>
        </div>
    );

    const prefixesTab = (
        <div>
            <p className="mt-0 mx-0 mb-4 text-[13px] text-[color:var(--c-muted)]">{HELP.devAddrPrefixes}</p>
            {form.devAddrPrefixes.length === 0 && <p className="mt-0 mx-0 mb-4 text-[14px] text-[color:var(--c-muted)]">No prefixes: the global DevAddr pool is used.</p>}
            <div className="flex flex-col gap-3 mb-4">
                {form.devAddrPrefixes.map((p, i) => (
                    <div key={i} className="flex items-center gap-3">
                        <input className={`${FIELD} max-w-[320px]`} type="text" placeholder="0000ff00/24" spellCheck={false} aria-label={`DevAddr prefix ${i + 1}`} maxLength={11} value={p} onChange={setPrefix(i)} />
                        <button type="button" onClick={() => removePrefix(i)} title="Remove prefix" aria-label={`Remove DevAddr prefix ${i + 1}`} className="w-9 h-9 p-0 inline-flex items-center justify-center border-none rounded-[6px] text-white bg-[#e74c3c] cursor-pointer shrink-0"><TrashIcon /></button>
                    </div>
                ))}
            </div>
            <button type="button" onClick={addPrefix} disabled={form.devAddrPrefixes.length >= MAX_PREFIXES} className={`${SMALL_BTN} disabled:opacity-[0.5] disabled:cursor-not-allowed`}><PlusIcon />Add prefix</button>
        </div>
    );

    return (
        <div className={pageClass(isCollapsed)}>
            <h2 className="mb-5">{isEdit ? 'Edit tenant' : 'Add tenant'}</h2>

            <form onSubmit={submit} noValidate className={CARD} aria-busy={loading}>
                <div role="tablist" aria-label="Tenant" className="flex gap-1 px-5 max-[480px]:px-2 border-b border-b-[color:var(--c-border)]">
                    {TABS.map((t) => (
                        <button
                            key={t.key}
                            type="button"
                            role="tab"
                            aria-selected={tab === t.key}
                            onClick={() => setTab(t.key)}
                            className={`inline-flex items-center justify-center py-3.5 px-3 whitespace-nowrap -mb-px bg-transparent border-x-0 border-t-0 border-b-2 border-solid font-[inherit] text-[15px] cursor-pointer max-[480px]:flex-1 max-[480px]:px-1 max-[480px]:whitespace-normal max-[480px]:text-center max-[480px]:text-[13px] ${tab === t.key ? 'font-semibold text-[color:var(--c-accent2)] border-b-[color:var(--c-accent2)]' : 'font-medium text-[color:var(--c-text)] border-b-transparent hover:text-[color:var(--c-accent2)]'}`}
                        >{t.label}</button>
                    ))}
                </div>

                <div className="p-6 max-[480px]:p-4" role="tabpanel" aria-label={TABS.find((t) => t.key === tab).label}>
                    {loading ? <p className="m-0 text-[color:var(--c-muted)]">Loading...</p> : tab === 'general' ? generalTab : tab === 'tags' ? tagsTab : prefixesTab}
                </div>

                <div className="flex items-center gap-3 px-6 pb-6 max-[480px]:px-4 max-[480px]:pb-4 max-[480px]:flex-col-reverse max-[480px]:[&>button]:w-full">
                    <button type="submit" disabled={saving || loading} className="inline-flex items-center justify-center h-10 py-0 px-6 font-[inherit] text-[13px] font-bold uppercase tracking-[0.05em] text-[color:var(--c-on-accent)] bg-[color:var(--c-accent)] border-none rounded-[4px] cursor-pointer hover:bg-[color:var(--c-accent-hover)] disabled:opacity-[0.65] disabled:cursor-default">
                        {saving ? 'Saving...' : (isEdit ? 'Save changes' : 'Create tenant')}
                    </button>
                    <button type="button" onClick={backToList} disabled={saving} className="inline-flex items-center justify-center h-10 py-0 px-6 font-[inherit] text-[13px] font-semibold text-[color:var(--c-text)] bg-[color:var(--c-tint)] border border-[color:var(--c-border)] rounded-[4px] cursor-pointer hover:border-[color:var(--c-accent2)] disabled:opacity-[0.65] disabled:cursor-default">Cancel</button>
                </div>
            </form>
        </div>
    );
}
