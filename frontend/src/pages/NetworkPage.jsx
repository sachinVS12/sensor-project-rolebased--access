import { useEffect, useRef, useState } from 'react';
import { toast } from '../utils/toast';
import { copyText } from '../utils/keys';
import { pageClass } from '../utils/layout';
import { SOURCE_TEXT, TENANT_RENAMED, withRename } from '../utils/tenants';

// Network page - two tabs:
//   Tenants     the tenant NAMES and IDs, a read only list: the tenants of ChirpStack (API /api/tenants) plus the ones saved in
//               Settings > Tenant Keys (API /api/network/saved-tenants). Choosing the tenant to work with is done on the Topology page.
//               A tenant owns applications, device profiles and gateways. The tenant the dashboard works with is marked "In use";
//               it is chosen on the Topology page (the dropdown activates a tenant saved in Settings > Tenant Keys).
//   Active Details  the connection at a glance (API /api/network): address, connected or not, the tenant in use and the counts,
//               and a Test Connection button (POST /api/network/test) that checks the connection that is in use.
const TABS = [
    { key: 'tenants', label: 'Tenants' },
    { key: 'chirpstack', label: 'Active Details' },
];


// fixed column widths (they add up to 100%), so the headers and the cells always line up
const COLUMNS = [
    { key: 'name', label: 'Tenant Name', width: 'w-[35%]', align: 'left' },
    { key: 'id', label: 'Tenant ID', width: 'w-[50%]', align: 'left' },
    { key: 'active', label: 'Active', width: 'w-[15%]', align: 'center' },
];

const FIELD = 'block w-full h-9.5 py-0 px-2.5 m-0 box-border border border-[color:var(--c-border-strong)] rounded-[6px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none';
const CARD = 'bg-[color:var(--c-surface)] rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)] overflow-hidden';

// ChirpStack's rows first; a tenant that is only saved in Settings > Tenant Keys is added. Every tenant once, by ID. -> [{ id, name }]
function mergeTenants(fromChirpstack, saved) {
    // the name saved in Settings > Tenant Keys (and changed on the Topology canvas) wins over the name ChirpStack has
    const savedName = new Map((saved || []).filter((t) => t.name).map((t) => [String(t.id).toLowerCase(), t.name]));
    const rows = (fromChirpstack || []).map((t) => ({ id: t.id, name: savedName.get(String(t.id).toLowerCase()) || t.name }));
    const have = new Set(rows.map((t) => String(t.id).toLowerCase()));
    saved.forEach((t) => { if (!have.has(String(t.id).toLowerCase())) rows.push({ id: t.id, name: t.name }); });
    return rows.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
}

// What the page showed last time (kept while the app is open): a revisit draws it at once and swaps in the new answer when it comes.
let lastShown = null;   // { overview, tenants }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// GET /api/network -> { data, stale }. The overview already carries the tenant list (one request, not two in a row).
async function fetchOverview(fresh) {
    const res = await fetch(`/api/network${fresh ? '?fresh=1' : ''}`, { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Failed to load the ChirpStack state');
    return { data, stale: res.headers.get('X-Stale') === '1' };
}

// the tenants saved in Settings > Tenant Keys (name + ID only, no token): they show even when ChirpStack cannot list tenants
async function fetchSaved() {
    try {
        const res = await fetch('/api/network/saved-tenants', { cache: 'no-store' });
        const data = await res.json().catch(() => []);
        if (res.ok && Array.isArray(data)) return data;
    } catch { /* the ChirpStack list still shows */ }
    return [];
}

// the rows of the Tenants tab from one overview answer
function tenantsOf(info, saved) {
    let fromChirpstack = [];
    if (info && Array.isArray(info.tenants)) fromChirpstack = info.tenants;
    else if (info && info.tenantDetail) fromChirpstack = [info.tenantDetail];   // a key of one tenant: the tenant it belongs to
    return mergeTenants(fromChirpstack, saved);
}

export default function NetworkPage({ isCollapsed }) {
    const [tab, setTab] = useState('tenants');
    const [overview, setOverview] = useState(() => (lastShown ? { ...lastShown.overview, tenant: lastShown.overview && lastShown.overview.tenant ? withRename(lastShown.overview.tenant) : null } : null));   // GET /api/network
    const [tenants, setTenants] = useState(() => (lastShown ? lastShown.tenants.map(withRename) : []));
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');

    const [testing, setTesting] = useState(false);  // Test Connection is running
    const alive = useRef(true);
    const loadId = useRef(0);
    useEffect(() => () => { alive.current = false; }, []);

    // fresh = check the connection now (Refresh / Test Connection) instead of the server's cached check
    const loadAll = async ({ fresh = false } = {}) => {
        const id = ++loadId.current;
        const current = () => alive.current && id === loadId.current;
        setLoading(true);
        const savedP = fetchSaved();
        try {
            // the server answers at once from memory; what it does not have yet it marks stale and fetches in the background,
            // so the page shows the answer at once and quietly asks again every second until it is complete (at most ~15 s)
            const MAX = 15;
            for (let attempt = 0; attempt < MAX; attempt++) {
                const { data, stale } = await fetchOverview(fresh && attempt === 0);
                const saved = await savedP;
                if (!current()) return;
                const rows = tenantsOf(data, saved);
                setOverview(data);
                setTenants(rows);
                lastShown = { overview: data, tenants: rows };
                setLoading(false);
                if (!stale || attempt === MAX - 1) break;
                await sleep(attempt < 3 ? 600 : 1000);
                if (!current()) return;
            }
        } catch (err) {
            if (!current()) return;
            toast.error(err.message);
            const saved = await savedP;
            if (!current()) return;
            if (!lastShown) setTenants(mergeTenants([], saved));
        } finally {
            if (current()) setLoading(false);
        }
    };

    useEffect(() => { loadAll(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

    // a tenant renamed on the Topology canvas while this page is open: the new name shows at once
    useEffect(() => {
        const onRename = (e) => {
            const { id, name } = e.detail || {};
            const same = (t) => t && String(t.id).toLowerCase() === id;
            setTenants((rows) => rows.map((t) => (same(t) ? { ...t, name } : t)));
            setOverview((o) => (o && same(o.tenant) ? { ...o, tenant: { ...o.tenant, name } } : o));
        };
        window.addEventListener(TENANT_RENAMED, onRename);
        return () => window.removeEventListener(TENANT_RENAMED, onRename);
    }, []);

    // the tenant the dashboard works with now (activated on the Topology page): it gets the tick in the Active column
    const inUseId = overview && overview.tenant && overview.tenant.id ? String(overview.tenant.id).toLowerCase() : '';
    const isActive = (t) => !!inUseId && String(t.id).toLowerCase() === inUseId;
    const syncOn = !!(overview && overview.enabled);
    // true: an admin API key; false: ChirpStack works but this key (of one tenant) may not manage tenants; null: not known
    const keyLimited = !!(overview && overview.enabled && overview.connected && overview.canManageTenants === false);

    // Test Connection: asks ChirpStack now with the connection in use (POST /api/network/test); the answer is a toast
    const testConnection = async () => {
        setTesting(true);
        try {
            const res = await fetch('/api/network/test', { method: 'POST' });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'The connection test failed');
            if (data.ok) toast.success(data.message || 'Connected.');
            else toast.error(data.error || 'Cannot reach ChirpStack');
            await loadAll();   // the status card shows the same result (the test is now the server's cached check)
        } catch (err) {
            toast.error(err.message);
        } finally {
            setTesting(false);
        }
    };

    const copyId = async (id) => {
        if (await copyText(id)) toast.success('Tenant ID copied');
        else toast.error('Could not copy. Select the ID and copy it by hand.');
    };

    const shown = tenants.filter((t) => {
        const q = search.trim().toLowerCase();
        return !q || (t.name || '').toLowerCase().includes(q) || (t.id || '').toLowerCase().includes(q);
    });

    // ---- styles ----
    const alignClass = (key) => (COLUMNS.find((c) => c.key === key).align === 'center' ? 'text-center' : 'text-left');
    const thClass = (key) => `py-2.5 px-3 ${alignClass(key)} bg-[color:var(--c-header)] text-[color:var(--c-on-header)] text-[14px] font-bold border-b-2 border-b-[color:var(--c-header-line)] whitespace-nowrap`;
    const tdClass = (key) => `py-2.5 px-3 ${alignClass(key)} border-b border-b-[color:var(--c-border)] text-[14px] leading-[1.4] text-[color:var(--c-text)] align-middle [overflow-wrap:anywhere]`;

    const emptyText = loading && !overview
        ? 'Loading...'
        : !syncOn && tenants.length === 0
            ? 'ChirpStack sync is off. Set the ChirpStack address in backend/.env, save a tenant in Settings > Tenant Keys and choose it on the Topology page.'
            : keyLimited && tenants.length === 0
                ? 'This API key cannot list tenants (see the note above).'
                : tenants.length === 0
                ? 'No tenants yet - save one in Settings > Tenant Keys'
                : 'No tenant matches your search';

    // ---- tab: Tenants ----
    const tenantsTab = (
        <div className="p-5 max-[480px]:p-3">
            <div className="flex justify-between items-center gap-3 mb-3 flex-wrap">
                <h3 className="m-0 text-[color:var(--c-text-2)]">Tenant List</h3>
                <div className="flex items-center gap-3 flex-wrap">
                    <input
                        className="block h-9.5 py-0 px-2.5 m-0 box-border border border-[color:var(--c-border-strong)] rounded-[6px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none w-[280px] max-w-full max-[480px]:w-full"
                        placeholder="Search by name or ID"
                        aria-label="Search tenants"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                    />
                    <button
                        type="button"
                        onClick={() => loadAll({ fresh: true })}
                        disabled={loading}
                        className={`h-9.5 py-0 px-4.5 bg-[color:var(--c-surface)] text-[color:var(--c-accent2)] border border-[color:var(--c-accent2)] rounded-[6px] text-[14px] ${loading ? 'cursor-default' : 'cursor-pointer'}`}
                    >{loading ? 'Loading...' : 'Refresh'}</button>
                </div>
            </div>

            {keyLimited && (
                <div className="mb-3 py-3 px-4 rounded-[8px] border border-[color:var(--c-warning)] text-[13px] leading-[1.5] text-[color:var(--c-text)]" role="alert">
                    <strong>This API key cannot manage tenants.</strong> ChirpStack lists, creates, edits and deletes tenants only for an <strong>admin API key</strong> (in ChirpStack: Network Server &gt; API keys), not for a key that belongs to one tenant. Everything else (applications, devices, gateways) keeps working with the key you have. To manage tenants, create an admin key, save it in Settings &gt; Tenant Keys and choose it on the Topology page.
                </div>
            )}

            <div className="border border-[color:var(--c-border)] rounded-[8px] overflow-x-auto [-webkit-overflow-scrolling:touch]">
                <table className="w-full border-collapse table-fixed min-w-[480px]">
                    <colgroup>
                        {COLUMNS.map((c) => (<col key={c.key} className={c.width} />))}
                    </colgroup>
                    <thead>
                        <tr>
                            {COLUMNS.map((c) => (<th key={c.key} className={thClass(c.key)}>{c.label}</th>))}
                        </tr>
                    </thead>
                    <tbody className="[&>tr:last-child>td]:border-b-0">
                        {shown.length === 0 && (
                            <tr>
                                <td colSpan={COLUMNS.length} className="text-[14px] align-middle text-center text-[color:var(--c-muted)] py-6 px-3">{emptyText}</td>
                            </tr>
                        )}

                        {shown.map((t, i) => (
                            <tr key={t.id} className={i % 2 === 0 ? 'bg-[color:var(--c-surface)]' : 'bg-[color:var(--c-surface-2)]'}>
                                <td className={`${tdClass('name')} font-semibold`}>
                                    {t.name}
                                </td>
                                <td className={tdClass('id')}>
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                                        <code className="text-[13px] text-[color:var(--c-text)] [overflow-wrap:anywhere]">{t.id}</code>
                                        <button type="button" onClick={() => copyId(t.id)} title="Copy Tenant ID" className="py-[3px] px-2.5 bg-[color:var(--c-surface)] text-[color:var(--c-accent2)] border border-[color:var(--c-accent2)] rounded-[4px] cursor-pointer text-[12px] leading-[1.3] shrink-0">Copy</button>
                                    </div>
                                </td>
                                <td className={tdClass('active')}>
                                    {isActive(t) && (
                                        <span className="inline-flex items-center justify-center text-[color:var(--c-success)]" role="img" aria-label="Active tenant" title="The dashboard works with this tenant">
                                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg>
                                        </span>
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {(!keyLimited || tenants.length > 0) && <p className="text-[12px] text-[color:var(--c-muted)] mt-3 mx-0 mb-0">{tenants.length} tenant{tenants.length === 1 ? '' : 's'} listed. To work with another tenant, choose it on the Topology page.</p>}
        </div>
    );

    // ---- tab: ChirpStack ----
    const counts = overview ? overview.counts : {};
    const countOf = (n) => (n === null || n === undefined ? '-' : n.toLocaleString('en-US'));
    const status = !overview
        ? { text: 'Loading...', tone: 'text-[color:var(--c-muted)]' }
        : !overview.enabled
            ? { text: 'Sync is off', tone: 'text-[color:var(--c-muted)]' }
            : overview.connected
                ? { text: 'Connected', tone: 'text-[color:var(--c-success)]' }
                : { text: 'Not connected', tone: 'text-[color:var(--c-danger)]' };

    const chirpstackTab = (
        <div className="p-5 max-[480px]:p-3">
            <div className="flex justify-between items-center gap-3 mb-4 flex-wrap">
                <h3 className="m-0 text-[color:var(--c-text-2)]">ChirpStack Connection</h3>
                <div className="flex items-center gap-3 flex-wrap">
                    <button
                        type="button"
                        onClick={() => loadAll({ fresh: true })}
                        disabled={loading}
                        className={`h-9.5 py-0 px-4.5 bg-[color:var(--c-surface)] text-[color:var(--c-accent2)] border border-[color:var(--c-accent2)] rounded-[6px] text-[14px] ${loading ? 'cursor-default' : 'cursor-pointer'}`}
                    >{loading ? 'Loading...' : 'Refresh'}</button>
                    <button
                        type="button"
                        onClick={testConnection}
                        disabled={testing || loading}
                        className={`h-9.5 py-0 px-4.5 bg-[color:var(--c-surface)] text-[color:var(--c-accent2)] border border-[color:var(--c-accent2)] rounded-[6px] text-[14px] ${testing || loading ? 'cursor-default opacity-[0.65]' : 'cursor-pointer'}`}
                    >{testing ? 'Testing...' : 'Test Connection'}</button>
                </div>
            </div>

            <div className="grid [grid-template-columns:repeat(auto-fit,_minmax(min(220px,_100%),_1fr))] gap-4 mb-4">
                <div className="border border-[color:var(--c-border)] rounded-[8px] p-4">
                    <div className="text-[13px] text-[color:var(--c-text-2)] mb-1.5">Status</div>
                    <div className={`text-[20px] font-bold ${status.tone}`} role="status">{overview && overview.connected ? '● ' : '○ '}{status.text}</div>
                    {overview && overview.enabled && !overview.connected && overview.error && (
                        <p className="mt-2 mx-0 mb-0 text-[12px] text-[color:var(--c-danger)] [overflow-wrap:anywhere]" role="alert">{overview.error}</p>
                    )}
                    {overview && !overview.enabled && <p className="mt-2 mx-0 mb-0 text-[12px] text-[color:var(--c-muted)]">Set the ChirpStack address in backend/.env, then save a tenant in Settings &gt; Tenant Keys and choose it on the Topology page.</p>}
                    {overview && overview.connected && overview.canManageTenants === true && <p className="mt-2 mx-0 mb-0 text-[12px] text-[color:var(--c-muted)]">API key: admin key, it can manage tenants.</p>}
                    {keyLimited && <p className="mt-2 mx-0 mb-0 text-[12px] text-[color:var(--c-warning)]">API key: it cannot manage tenants (it belongs to one tenant). Tenants need an admin API key.</p>}
                </div>
                <div className="border border-[color:var(--c-border)] rounded-[8px] p-4 min-w-0">
                    <div className="text-[13px] text-[color:var(--c-text-2)] mb-1.5">REST API address</div>
                    <div className="text-[15px] font-semibold text-[color:var(--c-text)] [overflow-wrap:anywhere]">{(overview && overview.apiUrl) || '-'}</div>
                </div>
                <div className="border border-[color:var(--c-border)] rounded-[8px] p-4 min-w-0">
                    <div className="text-[13px] text-[color:var(--c-text-2)] mb-1.5">API token</div>
                    <div className="text-[15px] font-semibold text-[color:var(--c-text)] [overflow-wrap:anywhere]">{overview && overview.token && overview.token.set ? `Saved ${overview.token.hint || ''}`.trim() : 'Not set'}</div>
                    <p className="mt-1.5 mx-0 mb-0 text-[12px] text-[color:var(--c-muted)]">Only the end is shown. The full token stays on the server.</p>
                </div>
                <div className="border border-[color:var(--c-border)] rounded-[8px] p-4 min-w-0">
                    <div className="text-[13px] text-[color:var(--c-text-2)] mb-1.5">Tenant in use</div>
                    {overview && overview.tenant ? (
                        <>
                            <div className="text-[15px] font-semibold text-[color:var(--c-text)] [overflow-wrap:anywhere]">{overview.tenant.name || 'Name not available'}</div>
                            <code className="block mt-1 text-[12px] text-[color:var(--c-muted)] [overflow-wrap:anywhere]">{overview.tenant.id}</code>
                            <p className="mt-1.5 mx-0 mb-0 text-[12px] text-[color:var(--c-muted)]">{SOURCE_TEXT[overview.tenant.source] || ''}</p>
                        </>
                    ) : (
                        <div className="text-[15px] font-semibold text-[color:var(--c-muted)]">-</div>
                    )}
                </div>
            </div>

            <div className="grid [grid-template-columns:repeat(auto-fit,_minmax(min(160px,_100%),_1fr))] gap-4">
                {[['Tenants', counts.tenants], ['Applications', counts.applications], ['Device profiles', counts.deviceProfiles]].map(([label, n]) => (
                    <div key={label} className="border border-[color:var(--c-border)] rounded-[8px] p-4">
                        <div className="text-[13px] text-[color:var(--c-text-2)] mb-1.5">{label}</div>
                        <div className="text-[30px] max-[480px]:text-[26px] font-bold text-[color:var(--c-text)]">{countOf(n)}</div>
                    </div>
                ))}
            </div>

            <p className="text-[12px] text-[color:var(--c-muted)] mt-4 mx-0 mb-0">This page only shows the connection. The tenant is chosen on the Topology page (its API key is saved in Settings &gt; Tenant Keys); the address is set in backend/.env.</p>
        </div>
    );

    return (
        <div className={pageClass(isCollapsed)}>
            <h2 className="mb-5">Network</h2>

            <div className={CARD}>
                <div role="tablist" aria-label="Network" className="flex gap-1 px-4 max-[480px]:px-2 border-b border-b-[color:var(--c-border)]">
                    {TABS.map((t) => (
                        <button
                            key={t.key}
                            type="button"
                            role="tab"
                            aria-selected={tab === t.key}
                            onClick={() => setTab(t.key)}
                            className={`inline-flex items-center justify-center py-3.5 px-4 whitespace-nowrap -mb-px bg-transparent border-x-0 border-t-0 border-b-2 border-solid font-[inherit] text-[15px] cursor-pointer max-[480px]:flex-1 ${tab === t.key ? 'font-bold text-[color:var(--c-accent)] border-b-[color:var(--c-accent)]' : 'font-medium text-[color:var(--c-text-2)] border-b-transparent hover:text-[color:var(--c-text)]'}`}
                        >{t.label}</button>
                    ))}
                </div>
                <div role="tabpanel" aria-label={tab === 'tenants' ? 'Tenants' : 'Active Details'}>
                    {tab === 'tenants' ? tenantsTab : chirpstackTab}
                </div>
            </div>
        </div>
    );
}
