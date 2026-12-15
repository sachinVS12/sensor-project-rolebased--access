// Managers page API: create / edit / delete a manager, scopes, password handling. Run: node test/manager.controller.test.js
const Module = require('module'); const assert = require('assert');

const CO_A = '1b2c3d4e-0000-4000-8000-123456789abc';
const CO_B = '2b2c3d4e-0000-4000-8000-123456789abc';
let rows = [];
let seq = 0;
const companies = { [CO_A]: 'Sarayu', [CO_B]: 'Globex' };
const withCompany = (r) => ({ ...r, companyName: companies[r.companyId] || null });
const stubs = {
  '../models/Manager': {
    list: async () => rows.map(withCompany),
    findById: async (id) => { const r = rows.find((x) => x._id === id); return r ? { ...r } : null; },
    findByEmail: async (email, excludeId = null) => rows.find((x) => x.email.toLowerCase() === email.toLowerCase() && x._id !== excludeId) || null,
    create: async (f) => { const r = { _id: `m${++seq}`, ...f }; rows.push(r); return { ...r }; },
    update: async (id, f) => { const r = rows.find((x) => x._id === id); if (!r) return null; Object.assign(r, f); return { ...r }; },
    remove: async (id) => { const i = rows.findIndex((x) => x._id === id); return i < 0 ? null : rows.splice(i, 1)[0]; },
  },
  '../models/Company': { findById: async (id) => (companies[id] ? { _id: id, companyName: companies[id] } : null) },
};
const orig = Module._load;
Module._load = function (req, ...rest) { return stubs[req] || orig.call(this, req, ...rest); };
const c = require(require('path').join(__dirname, '..', 'src', 'controllers', 'manager.controller.js'));
const { verifyHash } = require('../src/services/auth.service');
const { cleanScopes, FEATURES, ACTIONS } = require('../src/utils/managerScopes');
const res = () => { const r = { code: 200 }; r.status = (n) => { r.code = n; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };
const ok = { fullName: 'Manager', email: 'Manager@Gmail.com', password: 'secret123', companyId: CO_A, assignAccess: 'all' };

(async () => {
  // scopes catalog
  let r = res(); c.getScopes({}, r);
  assert.strictEqual(r.body.features.length, FEATURES.length); assert.strictEqual(r.body.actions.length, ACTIONS.length);
  assert.ok(r.body.features.some((f) => f.key === 'users') && r.body.features.some((f) => f.key === 'gateway'));
  assert.deepStrictEqual(cleanScopes({ gateway: ['delete', 'view', 'view'], users: [] }).scopes, { gateway: ['view', 'delete'] }, 'ordered, no duplicates, empty features dropped');
  assert.ok(cleanScopes({ nope: ['view'] }).error && cleanScopes({ gateway: ['fly'] }).error && cleanScopes([]).error);

  // validation
  const bad = async (patch, field) => { const x = res(); await c.createManager({ body: { ...ok, ...patch } }, x); assert.strictEqual(x.code, 400, JSON.stringify(patch)); assert.strictEqual(x.body.field, field); };
  await bad({ fullName: '  ' }, 'fullName');
  await bad({ email: 'nope' }, 'email');
  await bad({ password: '' }, 'password');
  await bad({ password: 'short' }, 'password');
  await bad({ companyId: '' }, 'companyId');
  await bad({ assignAccess: 'some' }, 'assignAccess');
  await bad({ featureScopes: { gateway: ['fly'] } }, 'featureScopes');
  r = res(); await c.createManager({ body: { ...ok, companyId: '9b2c3d4e-0000-4000-8000-123456789abc' } }, r); assert.strictEqual(r.code, 400, 'a company that does not exist is refused');
  assert.strictEqual(rows.length, 0, 'nothing was saved');

  // create: the password is a hash, never sent back; the e-mail is lower case; the company name is shown
  r = res(); await c.createManager({ body: ok }, r);
  assert.strictEqual(r.code, 201); assert.strictEqual(r.body.email, 'manager@gmail.com'); assert.strictEqual(r.body.companyName, 'Sarayu');
  assert.ok(!('passwordHash' in r.body) && !JSON.stringify(r.body).includes('secret123'));
  assert.ok(verifyHash('secret123', rows[0].passwordHash) && rows[0].passwordHash !== 'secret123');
  const id = r.body._id;

  // duplicate e-mail (any case)
  r = res(); await c.createManager({ body: { ...ok, email: 'MANAGER@gmail.com' } }, r); assert.strictEqual(r.code, 409); assert.strictEqual(r.body.field, 'email');

  // list never shows a hash
  r = res(); await c.getManagers({}, r); assert.strictEqual(r.body.length, 1); assert.ok(!('passwordHash' in r.body[0]));

  // edit: empty password keeps the old hash, scopes stay when not sent, a new password is hashed
  const oldHash = rows[0].passwordHash;
  r = res(); await c.updateManager({ params: { id }, body: { ...ok, password: '', fullName: 'Renamed', companyId: CO_B } }, r);
  assert.strictEqual(r.code, 200); assert.strictEqual(r.body.fullName, 'Renamed'); assert.strictEqual(r.body.companyName, 'Globex'); assert.strictEqual(rows[0].passwordHash, oldHash);
  r = res(); await c.updateManager({ params: { id }, body: { ...ok, featureScopes: { gateway: ACTIONS.map((a) => a.key), users: ['view'] } } }, r);
  assert.strictEqual(r.body.featureScopes.gateway.length, 6); assert.deepStrictEqual(r.body.featureScopes.users, ['view']);
  r = res(); await c.updateManager({ params: { id }, body: { ...ok, password: 'brandnew99' } }, r);
  assert.strictEqual(r.code, 200); assert.ok(verifyHash('brandnew99', rows[0].passwordHash)); assert.strictEqual(r.body.featureScopes.users[0], 'view', 'scopes kept when not sent');
  r = res(); await c.updateManager({ params: { id: 'nope' }, body: ok }, r); assert.strictEqual(r.code, 404);

  // a second manager cannot take the e-mail of the first
  r = res(); await c.createManager({ body: { ...ok, email: 'other@x.com' } }, r); assert.strictEqual(r.code, 201); const other = r.body._id;
  r = res(); await c.updateManager({ params: { id: other }, body: ok }, r); assert.strictEqual(r.code, 409);

  // delete
  r = res(); await c.deleteManager({ params: { id } }, r); assert.strictEqual(r.code, 200);
  r = res(); await c.deleteManager({ params: { id } }, r); assert.strictEqual(r.code, 404);
  console.log('manager.controller: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
