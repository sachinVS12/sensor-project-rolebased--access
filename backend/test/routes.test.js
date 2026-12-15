// Which addresses the server answers with the UI (200) and which with a 404. Run: node test/routes.test.js
const assert = require('assert');
const { isUiPath, normalizePath } = require('../src/config/routes.js');

for (const ok of ['/', '/admin', '/admin/', '/login', '/forgot-password', '/reset-password', '/admin/dashboard', '/admin/dashboard/', '/Admin/Dashboard',
<<<<<<< HEAD
  '/admin/network', '/admin/companies', '/admin/digital-meters', '/admin/managers', '/admin/users', '/admin/topology', '/admin/gateway', '/admin/location', '/admin/device-creation', '/admin/device-profile', '/admin/application', '/admin/tabular-view', '/admin/graph-view', '/admin/downlink', '/admin/task', '/admin/analysis', '/admin/settings',
=======
  '/admin/network', '/admin/companies', '/admin/managers', '/admin/users', '/admin/topology', '/admin/gateway', '/admin/location', '/admin/device-creation', '/admin/device-profile', '/admin/application', '/admin/tabular-view', '/admin/graph-view', '/admin/downlink', '/admin/task', '/admin/analysis', '/admin/settings',
>>>>>>> origin/main
  '/admin/tabular-view/0011223344556677/history', '/admin/tabular-view/0011223344556677/latest', '/admin/tabular-view/0011AABB44556677/latest',
  '/admin/network/tenant/new', '/admin/network/tenant/NEW/', '/admin/network/tenant/1b2c3d4e-0000-4000-8000-123456789abc',
  // manager and user: their own four screens
  '/manager', '/manager/', '/user', '/manager/dashboard', '/manager/tabular-view', '/manager/graph-view', '/Manager/Graph-View/', '/user/dashboard', '/user/tabular-view', '/user/graph-view',
  '/manager/settings', '/Manager/Settings/', '/user/settings',
  '/manager/tabular-view/0011223344556677/history', '/user/tabular-view/0011223344556677/latest']) {
  assert.ok(isUiPath(ok), `${ok} should open the UI`);
}
for (const bad of ['/dashboard', '/admin/dashbord', '/admin/dashboard/extra', '/admin/topology/extra', '/admin/tabular-view/xyz/history', '/admin/tabular-view/0011223344556677', '/admin/tabular-view/0011223344556677/other',
  '/index.html', '/api/nodes', '/assets/app.js', '/admin//../etc',
  '/admin/network/tenant', '/admin/network/tenant/old', '/admin/network/tenant/1b2c3d4e', '/admin/network/tenant/new/extra', '/admin/network/other/new',
  // not part of a manager's / user's four screens
<<<<<<< HEAD
  '/manager/gateway', '/manager/digital-meters', '/user/digital-meters', '/user/downlink', '/manager/settings/extra', '/manager/network/tenant/new', '/user/admin/dashboard', '/manager/dashboard/extra',
=======
  '/manager/gateway', '/user/downlink', '/manager/settings/extra', '/manager/network/tenant/new', '/user/admin/dashboard', '/manager/dashboard/extra',
>>>>>>> origin/main
  '/manager/tabular-view/zz/history', '/users', '/managers']) {
  assert.ok(!isUiPath(bad), `${bad} should be a 404`);
}
assert.strictEqual(normalizePath('//admin//task//'), '/admin/task');
assert.strictEqual(normalizePath(''), '/');
console.log('routes (server): all checks passed');
