// Addresses of the site and the ID helpers. Run: node test/routes.test.js
import assert from 'node:assert';
import { createRequire } from 'node:module';
import { PAGE_PATHS, PAGE_TITLES, LOGIN_PATH, FORGOT_PATH, RESET_PATH, ADMIN_BASE, ROLE_BASES, ROLE_PAGES, canOpen, dashboardPath, resolveRoute, normalizePath, pathFor, payloadPath, breadcrumbsFor, tenantPath } from '../src/utils/routes.js';
import { sameId, euiParam, asList } from '../src/utils/ids.js';

const server = createRequire(import.meta.url)('../../backend/src/config/routes.js');

// ---- every sidebar page has an address and a title, and resolves back to itself
for (const [page, path] of Object.entries(PAGE_PATHS)) {
    assert.ok(path.startsWith(ADMIN_BASE + '/'), `${page}: ${path}`);
    assert.deepStrictEqual(resolveRoute(path), { kind: 'page', page }, path);
    assert.ok(PAGE_TITLES[page], `${page} has a title`);
}
assert.strictEqual(PAGE_PATHS.dashboard, '/admin/dashboard');
assert.strictEqual(new Set(Object.values(PAGE_PATHS)).size, Object.keys(PAGE_PATHS).length, 'no two pages share an address');

// ---- the server and the UI know exactly the same addresses
assert.deepStrictEqual([...server.ADMIN_PAGES].sort(), Object.values(PAGE_PATHS).sort(), 'backend/src/config/routes.js ADMIN_PAGES = utils/routes.js PAGE_PATHS');
assert.deepStrictEqual([...server.PUBLIC_PATHS].sort(), ['/', FORGOT_PATH, LOGIN_PATH, RESET_PATH].sort());
assert.strictEqual(server.ADMIN_BASE, ADMIN_BASE);
const samples = ['/', '/admin', '/admin/', '/login', '/forgot-password', '/reset-password', ...Object.values(PAGE_PATHS), '/Admin/Task/',
    '/admin/tabular-view/0011223344556677/history', '/admin/tabular-view/0011223344556677/latest', '/admin/tabular-view/0011223344556677/x',
    '/admin/tabular-view/zz/history', '/dashboard', '/admin/dashbord', '/admin/dashboard/extra', '/index.html', '/api/nodes',
    '/manager', '/manager/', '/user', '/manager/dashboard', '/Manager/Graph-View/', '/user/tabular-view', '/user/tabular-view/0011223344556677/history',
    '/manager/settings', '/manager/settings/x', '/user/downlink', '/manager/network/tenant/new', '/user/admin/dashboard', '/manager/tabular-view/zz/history', '/users', '/managers'];
for (const p of samples) {
    assert.strictEqual(resolveRoute(p).kind !== 'notfound', server.isUiPath(p), `server and UI agree on ${p}`);
}

// ---- the trail in the top bar: Dashboard > page, Dashboard alone on the dashboard, "Dashboard" always links back
assert.deepStrictEqual(breadcrumbsFor(resolveRoute('/admin/dashboard')), [{ label: 'Dashboard' }]);
assert.deepStrictEqual(breadcrumbsFor(resolveRoute('/admin/settings')), [{ label: 'Dashboard', path: '/admin/dashboard' }, { label: 'Settings' }]);
assert.deepStrictEqual(breadcrumbsFor(resolveRoute('/admin/gateway')), [{ label: 'Dashboard', path: '/admin/dashboard' }, { label: 'Gateway' }]);
assert.deepStrictEqual(breadcrumbsFor(resolveRoute('/admin/tabular-view/0011223344556677/latest')),
    [{ label: 'Dashboard', path: '/admin/dashboard' }, { label: 'Tabular View', path: '/admin/tabular-view' }, { label: 'Payload Latest' }]);
assert.strictEqual(breadcrumbsFor(resolveRoute('/admin/tabular-view/0011223344556677/history')).at(-1).label, 'Payload History');
// the Add tenant / Edit tenant page
const TID = '1b2c3d4e-0000-4000-8000-123456789abc';
assert.deepStrictEqual(resolveRoute('/admin/network/tenant/new'), { kind: 'tenant', page: 'tenant-form', tenantId: 'new' });
assert.deepStrictEqual(resolveRoute(`/Admin/Network/Tenant/${TID.toUpperCase()}/`), { kind: 'tenant', page: 'tenant-form', tenantId: TID });
for (const bad of ['/admin/network/tenant', '/admin/network/tenant/old', '/admin/network/tenant/1b2c3d4e', `/admin/network/tenant/${TID}/x`, '/admin/network/other/new']) assert.strictEqual(resolveRoute(bad).kind, 'notfound', `${bad} is not a page`);
assert.strictEqual(tenantPath(), '/admin/network/tenant/new'); assert.strictEqual(tenantPath(''), '/admin/network/tenant/new');
assert.strictEqual(tenantPath(TID.toUpperCase()), `/admin/network/tenant/${TID}`);
assert.deepStrictEqual(resolveRoute(tenantPath(TID)).tenantId, TID);
assert.deepStrictEqual(breadcrumbsFor(resolveRoute('/admin/network/tenant/new')), [{ label: 'Dashboard', path: '/admin/dashboard' }, { label: 'Network', path: '/admin/network' }, { label: 'Add tenant' }]);
assert.deepStrictEqual(breadcrumbsFor(resolveRoute(tenantPath(TID))).at(-1), { label: 'Edit tenant' });
assert.deepStrictEqual(breadcrumbsFor({ kind: 'root' }), [{ label: 'Dashboard' }], 'the root opens the dashboard');
for (const [page, path] of Object.entries(PAGE_PATHS)) {
    const trail = breadcrumbsFor(resolveRoute(path));
    assert.strictEqual(trail.at(-1).label, PAGE_TITLES[page], `${page}: the last crumb is the page`);
    assert.strictEqual(trail.at(-1).path, undefined, `${page}: the open page is not a link`);
    if (page !== 'dashboard') assert.strictEqual(trail[0].path, PAGE_PATHS.dashboard, `${page}: the trail starts with a link to the dashboard`);
    for (const c of trail.slice(0, -1)) assert.ok(Object.values(PAGE_PATHS).includes(c.path), `${page}: every link goes to a real page`);
}

// ---- what an address means
assert.deepStrictEqual(resolveRoute('/'), { kind: 'root' });
assert.deepStrictEqual(resolveRoute('/admin'), { kind: 'root' });
assert.deepStrictEqual(resolveRoute('/Admin/Dashboard/'), { kind: 'page', page: 'dashboard' });
assert.deepStrictEqual(resolveRoute('/login'), { kind: 'login' });
assert.deepStrictEqual(resolveRoute('/forgot-password'), { kind: 'forgot' });
assert.deepStrictEqual(resolveRoute('/reset-password'), { kind: 'reset' });
assert.deepStrictEqual(resolveRoute('/admin/tabular-view/0011AABB44556677/LATEST'), { kind: 'payload', page: 'payload-view', devEui: '0011aabb44556677', mode: 'latest' });
assert.strictEqual(resolveRoute('/admin/dashbord').kind, 'notfound');
assert.strictEqual(resolveRoute('/admin/tabular-view/123/history').kind, 'notfound');
assert.strictEqual(normalizePath('//a//b//'), '/a/b');

// ---- building addresses
assert.strictEqual(pathFor('task'), '/admin/task');
assert.strictEqual(pathFor('nope'), '/admin/dashboard');
assert.strictEqual(payloadPath('0011AABB44556677', 'history'), '/admin/tabular-view/0011aabb44556677/history');
assert.strictEqual(payloadPath('0011223344556677', 'weird'), '/admin/tabular-view/0011223344556677/history');
assert.strictEqual(resolveRoute(payloadPath('0011AABB44556677', 'latest')).devEui, '0011aabb44556677');

// ---- ID helpers
assert.ok(sameId('AABB', 'aabb ')); assert.ok(!sameId('aabb', 'aabc')); assert.ok(sameId('', null));
assert.strictEqual(euiParam(' 0011AABB44556677 '), '0011aabb44556677');
assert.strictEqual(euiParam('a&b=c'), 'a%26b%3Dc');
assert.deepStrictEqual(asList({ error: 'x' }), []); assert.deepStrictEqual(asList([1]), [1]);

// ---- manager and user: their own addresses, Dashboard, Tabular View, Graph View and Settings
assert.deepStrictEqual(ROLE_BASES, { admin: '/admin', manager: '/manager', user: '/user' });
for (const role of ['manager', 'user']) {
    assert.deepStrictEqual(ROLE_PAGES[role], ['dashboard', 'tabular', 'graph', 'settings'], `${role} sees four pages`);
    // the server lists exactly the addresses of those pages
    const mine = ROLE_PAGES[role].map((page) => pathFor(page, role));
    assert.deepStrictEqual([...server[`${role.toUpperCase()}_PAGES`]].sort(), mine.sort(), `${role}: server pages = UI pages`);
    for (const page of ROLE_PAGES[role]) {
        const path = pathFor(page, role);
        assert.ok(path.startsWith(`/${role}/`), path);
        assert.deepStrictEqual(resolveRoute(path), { kind: 'page', page, role }, path);
        assert.ok(canOpen(role, page));
    }
    for (const page of Object.keys(PAGE_PATHS).filter((p) => !ROLE_PAGES[role].includes(p))) {
        assert.ok(!canOpen(role, page), `${role} cannot open ${page}`);
        assert.strictEqual(resolveRoute(pathFor(page, role)).kind, 'notfound', `/${role}/... ${page} is not an address`);
    }
    assert.ok(!canOpen(role, 'tenant-form'));
    assert.deepStrictEqual(resolveRoute(`/${role}`), { kind: 'root', role });
    assert.deepStrictEqual(resolveRoute(`/${role}/`), { kind: 'root', role });
    assert.strictEqual(dashboardPath(role), `/${role}/dashboard`);
    assert.deepStrictEqual(resolveRoute(payloadPath('0011AABB44556677', 'latest', role)), { kind: 'payload', page: 'payload-view', devEui: '0011aabb44556677', mode: 'latest', role });
    assert.strictEqual(resolveRoute(`/${role}/network/tenant/new`).kind, 'notfound');
    assert.strictEqual(resolveRoute(`/${role}/admin/dashboard`).kind, 'notfound');
    // the trail of a manager / user links to their own dashboard and tabular view
    assert.deepStrictEqual(breadcrumbsFor(resolveRoute(`/${role}/graph-view`)), [{ label: 'Dashboard', path: `/${role}/dashboard` }, { label: 'Graph View' }]);
    assert.deepStrictEqual(breadcrumbsFor(resolveRoute(payloadPath('0011223344556677', 'history', role))),
        [{ label: 'Dashboard', path: `/${role}/dashboard` }, { label: 'Tabular View', path: `/${role}/tabular-view` }, { label: 'Payload History' }]);
}
assert.ok(canOpen('admin', 'settings') && canOpen('admin', 'tenant-form') && canOpen(undefined, 'settings'), 'the admin (and an unknown role = the old single login) opens every page');
assert.ok(canOpen('manager', 'payload-view') && canOpen('user', 'payload-view'), 'payload belongs to Tabular View');
assert.strictEqual(pathFor('graph', 'manager'), '/manager/graph-view');
assert.strictEqual(pathFor('graph', 'nobody'), '/admin/graph-view');
assert.strictEqual(pathFor('settings', 'user'), '/user/settings', 'only the address is built; the page itself is refused by resolveRoute');
assert.strictEqual(resolveRoute('/users').kind, 'notfound');
assert.strictEqual(resolveRoute('/admin/users').page, 'user', 'the Users page of the admin is not the user role');

console.log('routes (frontend): all checks passed');
