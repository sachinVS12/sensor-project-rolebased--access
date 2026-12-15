// Every address of the site is defined here, once. Pages are opened by these paths
// (e.g. http://localhost:5173/admin/dashboard), never by typing a string somewhere else.
//
// The server keeps the same list in backend/src/config/routes.js (it answers 404 for anything else);
// frontend/test/routes.test.js fails if the two lists ever differ.

export const LOGIN_PATH = '/login';
export const FORGOT_PATH = '/forgot-password';
export const RESET_PATH = '/reset-password';
export const ADMIN_BASE = '/admin';

// Three kinds of sign-in. The admin sees every page; a manager and a user see the same four: Dashboard, Tabular View,
// Graph View and Settings (their own Profile and Theme), on their own addresses (/manager/dashboard, /user/settings, ...). The server refuses everything else for them
// too (backend/src/config/rolePermissions.js), so this list is the menu, not the only lock.
export const ROLE_BASES = { admin: ADMIN_BASE, manager: '/manager', user: '/user' };
export const ROLE_PAGES = {
    admin: null,   // null = every page
    manager: ['dashboard', 'tabular', 'graph', 'settings'],
    user: ['dashboard', 'tabular', 'graph', 'settings']
};
export const ROLE_LABELS = { admin: 'Admin', manager: 'Manager', user: 'User' };
export const normalizeRole = (role) => (Object.prototype.hasOwnProperty.call(ROLE_BASES, role) ? role : 'admin');
// may this role open this page? (the payload page belongs to Tabular View)
export function canOpen(role, page) {
    const pages = ROLE_PAGES[normalizeRole(role)];
    if (!pages) return true;
    return pages.includes(page === 'payload-view' ? 'tabular' : page);
}

// page key (used by the sidebar and App.jsx) -> path
export const PAGE_PATHS = {
    dashboard: '/admin/dashboard',
    network: '/admin/network',
    company: '/admin/companies',
<<<<<<< HEAD
    'digital-meters': '/admin/digital-meters',
=======
>>>>>>> origin/main
    manager: '/admin/managers',
    user: '/admin/users',
    topology: '/admin/topology',
    gateway: '/admin/gateway',
    location: '/admin/location',
    'node-creation': '/admin/device-creation',
    'device-profile': '/admin/device-profile',
    application: '/admin/application',
    tabular: '/admin/tabular-view',
    graph: '/admin/graph-view',
    downlink: '/admin/downlink',
    task: '/admin/task',
    analysis: '/admin/analysis',
    settings: '/admin/settings'
};

export const PAGE_TITLES = {
    dashboard: 'Dashboard',
    network: 'Network',
    company: 'Companies',
<<<<<<< HEAD
    'digital-meters': 'Digital Meters',
=======
>>>>>>> origin/main
    manager: 'Managers',
    user: 'Users',
    topology: 'Topology',
    'tenant-form': 'Tenant',
    gateway: 'Gateway',
    location: 'Location',
    'node-creation': 'Device Creation',
    'device-profile': 'Device Profile',
    application: 'Application',
    tabular: 'Tabular View',
    graph: 'Graph View',
    downlink: 'Downlink',
    task: 'Task',
    analysis: 'Analysis',
    settings: 'Settings',
    'payload-view': 'Payload'
};

export const DEFAULT_PAGE = 'dashboard';
export const APP_TITLE = 'LoRaWAN Sensor Dashboard';

// Payload History / Payload Latest of one device: /admin/tabular-view/<devEui>/<history|latest>
export const PAYLOAD_MODES = ['history', 'latest'];
const PAYLOAD_PATH = /^\/admin\/tabular-view\/([0-9a-f]{16})\/(history|latest)$/;
// the Add tenant / Edit tenant page of the Network page
const TENANT_PATH = /^\/admin\/network\/tenant\/(new|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

const PAGE_BY_PATH = Object.fromEntries(Object.entries(PAGE_PATHS).map(([page, path]) => [path, page]));

// "/Admin/Task/" and "/admin/task" are the same address
export function normalizePath(pathname) {
    const p = String(pathname || '/').toLowerCase().replace(/\/{2,}/g, '/').replace(/\/+$/, '');
    return p === '' ? '/' : p;
}

// the address of a page for a role: pathFor('graph') = /admin/graph-view, pathFor('graph', 'manager') = /manager/graph-view
export function pathFor(page, role = 'admin') {
    const adminPath = PAGE_PATHS[page] || PAGE_PATHS[DEFAULT_PAGE];
    return ROLE_BASES[normalizeRole(role)] + adminPath.slice(ADMIN_BASE.length);
}

export function payloadPath(devEui, mode, role = 'admin') {
    const eui = String(devEui || '').trim().toLowerCase();
    const m = PAYLOAD_MODES.includes(mode) ? mode : 'history';
    return `${pathFor('tabular', role)}/${eui}/${m}`;
}

// What an address is:
//   { kind: 'root' }                      "/" or "/admin"  -> goes to the dashboard
//   { kind: 'login' | 'forgot' | 'reset' }
//   { kind: 'page', page }                one of PAGE_PATHS
//   { kind: 'payload', page: 'payload-view', devEui, mode }
//   { kind: 'tenant', page: 'tenant-form', tenantId }       tenantId is "new" (Add tenant) or the UUID of the tenant (Edit tenant)
//   { kind: 'notfound' }
//   a manager / user address (/manager/..., /user/...) gives the same, plus role: 'manager' | 'user'; a page the role may not
//   open (/manager/settings) is { kind: 'notfound' }. Admin routes have no role field.
const ROLE_PREFIX = /^\/(manager|user)(?=\/|$)/;
export function resolveRoute(pathname) {
    const path = normalizePath(pathname);
    const rp = ROLE_PREFIX.exec(path);
    if (rp) {
        const role = rp[1];
        const inner = resolveRoute(ADMIN_BASE + path.slice(rp[0].length));   // /manager/tabular-view -> /admin/tabular-view
        if (inner.kind === 'root') return { kind: 'root', role };
        if ((inner.kind === 'page' || inner.kind === 'payload') && canOpen(role, inner.page)) return { ...inner, role };
        return { kind: 'notfound' };
    }
    if (path === '/' || path === ADMIN_BASE) return { kind: 'root' };
    if (path === LOGIN_PATH) return { kind: 'login' };
    if (path === FORGOT_PATH) return { kind: 'forgot' };
    if (path === RESET_PATH) return { kind: 'reset' };
    if (PAGE_BY_PATH[path]) return { kind: 'page', page: PAGE_BY_PATH[path] };
    const m = PAYLOAD_PATH.exec(path);
    if (m) return { kind: 'payload', page: 'payload-view', devEui: m[1], mode: m[2] };
    const t = TENANT_PATH.exec(path);
    if (t) return { kind: 'tenant', page: 'tenant-form', tenantId: t[1] };
    return { kind: 'notfound' };
}

// the Add tenant page (no id) or the Edit tenant page of one tenant
export function tenantPath(tenantId) {
    const id = String(tenantId || '').trim().toLowerCase();
    return `${PAGE_PATHS.network}/tenant/${id || 'new'}`;
}

export const dashboardPath = (role = 'admin') => pathFor(DEFAULT_PAGE, role);

// The trail shown in the top bar: Dashboard > Gateway, Dashboard > Settings, ...
// A crumb with a `path` is a link back to that page; the last crumb is the open page and has no path.
//   dashboard         ->  Dashboard
//   any other page    ->  Dashboard > <page>
//   payload history   ->  Dashboard > Tabular View > Payload History   (or Payload Latest)
//   add / edit tenant ->  Dashboard > Network > Add tenant   (or Edit tenant)
export function breadcrumbsFor(route, role = (route && route.role) || 'admin') {
    const page = (route && route.page) || DEFAULT_PAGE;
    const home = { label: PAGE_TITLES[DEFAULT_PAGE], path: pathFor(DEFAULT_PAGE, role) };
    if (page === DEFAULT_PAGE) return [{ label: home.label }];
    if (page === 'payload-view') {
        return [home, { label: PAGE_TITLES.tabular, path: pathFor('tabular', role) }, { label: route && route.mode === 'latest' ? 'Payload Latest' : 'Payload History' }];
    }
    if (page === 'tenant-form') {
        return [home, { label: PAGE_TITLES.network, path: PAGE_PATHS.network }, { label: route && route.tenantId && route.tenantId !== 'new' ? 'Edit tenant' : 'Add tenant' }];
    }
    return [home, { label: PAGE_TITLES[page] || '' }];
}
