// Network > Tenants: the Add tenant / Edit tenant page (the same fields as ChirpStack's own tenant page: General, Tags, DevAddr prefixes)
// and what the tenant list shows (API /api/tenants).
export const MAX_COUNT = 1000000;
export const MAX_TAGS = 50;
export const MAX_PREFIXES = 20;

// DevAddr prefix of ChirpStack: 8 hex characters, a slash and the length (1-32), e.g. 0000ff00/24
const PREFIX = /^[0-9a-f]{8}\/([1-9]|[12][0-9]|3[0-2])$/i;
export const isDevAddrPrefix = (v) => PREFIX.test(String(v || '').trim());

// the form of a new tenant: everything off, both counts 0 (= unlimited), like in ChirpStack
export const emptyTenantForm = () => ({
    name: '',
    description: '',
    canHaveGateways: false,
    privateGatewaysUp: false,
    privateGatewaysDown: false,
    maxGatewayCount: '0',
    maxDeviceCount: '0',
    tags: [],            // [{ key, value }], shown as rows
    devAddrPrefixes: [], // ['0000ff00/24'], shown as rows
});

// a tenant as the server sends it -> the form
export const formFromTenant = (t) => ({
    name: t.name || '',
    description: t.description || '',
    canHaveGateways: !!t.canHaveGateways,
    privateGatewaysUp: !!t.privateGatewaysUp,
    privateGatewaysDown: !!t.privateGatewaysDown,
    maxGatewayCount: String(Number(t.maxGatewayCount) || 0),
    maxDeviceCount: String(Number(t.maxDeviceCount) || 0),
    tags: Object.entries(t.tags && typeof t.tags === 'object' ? t.tags : {}).map(([key, value]) => ({ key, value: String(value ?? '') })),
    devAddrPrefixes: Array.isArray(t.devAddrPrefixes) ? [...t.devAddrPrefixes] : [],
});

const countProblem = (raw, label, required) => {
    const v = String(raw ?? '').trim();
    if (v === '') return required ? `${label} is required (0 = unlimited)` : '';
    const n = Number(v);
    return Number.isInteger(n) && n >= 0 && n <= MAX_COUNT ? '' : `${label} must be a whole number from 0 to ${MAX_COUNT.toLocaleString('en-US')} (0 = unlimited)`;
};

// Rows that are completely empty are ignored (they are what "Add tag" / "Add prefix" leave behind).
const usedTags = (f) => (f.tags || []).filter((t) => String(t.key || '').trim() || String(t.value || '').trim());
const usedPrefixes = (f) => (f.devAddrPrefixes || []).map((p) => String(p || '').trim().toLowerCase()).filter(Boolean);

// -> { problem, tab } : the first problem as a sentence and the tab it is on ('general' | 'tags' | 'prefixes'), or { problem: '' } when the form is fine
export function validateTenantForm(f) {
    const name = String(f.name || '').trim();
    if (!name) return { problem: 'Name is required', tab: 'general' };
    if (name.length > 100) return { problem: 'Name must be 100 characters or fewer', tab: 'general' };
    if (String(f.description || '').trim().length > 500) return { problem: 'Description must be 500 characters or fewer', tab: 'general' };
    const count = countProblem(f.maxGatewayCount, 'Max. gateway count', false) || countProblem(f.maxDeviceCount, 'Max. device count', true);
    if (count) return { problem: count, tab: 'general' };

    const tags = usedTags(f);
    if (tags.length > MAX_TAGS) return { problem: `At most ${MAX_TAGS} tags`, tab: 'tags' };
    const seen = new Set();
    for (const t of tags) {
        const key = String(t.key || '').trim();
        if (!key) return { problem: 'Every tag needs a key', tab: 'tags' };
        if (key.length > 100) return { problem: 'A tag key must be 100 characters or fewer', tab: 'tags' };
        if (String(t.value || '').trim().length > 200) return { problem: `The value of tag "${key}" must be 200 characters or fewer`, tab: 'tags' };
        if (seen.has(key)) return { problem: `Tag "${key}" is there twice`, tab: 'tags' };
        seen.add(key);
    }

    const prefixes = usedPrefixes(f);
    if (prefixes.length > MAX_PREFIXES) return { problem: `At most ${MAX_PREFIXES} DevAddr prefixes`, tab: 'prefixes' };
    for (let i = 0; i < prefixes.length; i++) {
        if (!isDevAddrPrefix(prefixes[i])) return { problem: `DevAddr prefix "${prefixes[i]}" must look like 0000ff00/24 (8 hex characters, a slash and a length from 1 to 32)`, tab: 'prefixes' };
        if (prefixes.indexOf(prefixes[i]) !== i) return { problem: `DevAddr prefix ${prefixes[i]} is there twice`, tab: 'prefixes' };
    }
    return { problem: '', tab: '' };
}

// the body sent to the server
export const tenantPayload = (f) => ({
    name: String(f.name || '').trim(),
    description: String(f.description || '').trim(),
    canHaveGateways: !!f.canHaveGateways,
    privateGatewaysUp: !!f.privateGatewaysUp,
    privateGatewaysDown: !!f.privateGatewaysDown,
    maxGatewayCount: Number(String(f.maxGatewayCount ?? '').trim()) || 0,
    maxDeviceCount: Number(String(f.maxDeviceCount ?? '').trim()) || 0,
    tags: Object.fromEntries(usedTags(f).map((t) => [String(t.key).trim(), String(t.value || '').trim()])),
    devAddrPrefixes: usedPrefixes(f),
});

// 0 = no limit
export const limitLabel = (n) => (Number(n) > 0 ? Number(n).toLocaleString('en-US') : 'Unlimited');

// where the tenant in use was chosen (the server's "source")
export const SOURCE_TEXT = {
    Settings: 'activated from Settings > Tenant Keys (Topology page)',
    '.env': 'set in backend/.env',
    'first tenant': 'no tenant is set, so the first tenant of ChirpStack is used',
};

// the help texts behind the (?) icons, as in ChirpStack
export const HELP = {
    canHaveGateways: 'When enabled, the tenant can add and manage its own gateways.',
    privateGatewaysUp: 'When enabled, uplink frames received by this tenant\'s gateways are only forwarded to this tenant\'s devices.',
    privateGatewaysDown: 'When enabled, other tenants cannot use this tenant\'s gateways for downlink transmissions.',
    maxGatewayCount: 'The maximum number of gateways this tenant can have. 0 means unlimited.',
    maxDeviceCount: 'The maximum number of devices this tenant can have. 0 means unlimited.',
    tags: 'Key and value pairs to store extra information on the tenant. They are not part of the uplink messages.',
    devAddrPrefixes: 'Optional. One or more parts of the global DevAddr pool that are used for the devices of this tenant, e.g. 0000ff00/24 (0000ff00 - 0000ffff). When left empty, the global DevAddr pool is used.',
};

// A tenant renamed on the Topology canvas (Edit Tenant): the Network page may still hold the old list in memory, so it learns the new name here.
// The page that is open hears the event, a page opened later reads the registry.
export const TENANT_RENAMED = 'sensors:tenant-renamed';
const renamed = new Map();   // lowercase tenant ID -> new name
export function noteTenantRename(id, name) {
    const key = String(id || '').toLowerCase();
    if (!key) return;
    renamed.set(key, String(name || ''));
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(TENANT_RENAMED, { detail: { id: key, name: String(name || '') } }));
}
// a tenant row with its renamed name, when it was renamed
export const withRename = (t) => (t && renamed.has(String(t.id).toLowerCase()) ? { ...t, name: renamed.get(String(t.id).toLowerCase()) } : t);
