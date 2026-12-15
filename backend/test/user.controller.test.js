// Users page API: create / edit / delete a user with reporting managers. Run: node test/user.controller.test.js
const Module = require('module'); const assert = require('assert');

const CO_A = '1b2c3d4e-0000-4000-8000-123456789abc';
const CO_B = '2b2c3d4e-0000-4000-8000-123456789abc';
const MG_A = 'a1b2c3d4-0000-4000-8000-123456789abc';   // manager of company A
const MG_A2 = 'a2b2c3d4-0000-4000-8000-123456789abc';  // second manager of company A
const MG_B = 'b1b2c3d4-0000-4000-8000-123456789abc';   // manager of company B
const managers = { [MG_A]: { name: 'Manager', company: CO_A }, [MG_A2]: { name: 'Second', company: CO_A }, [MG_B]: { name: 'Other', company: CO_B } };
const companies = { [CO_A]: 'Sarayu', [CO_B]: 'Globex' };
let rows = [];
let seq = 0;
const withJoins = (r) => ({ ...r, companyName: companies[r.companyId] || null, managers: (r.links || []).map((id) => ({ _id: id, fullName: managers[id].name })) });
const stubs = {
  '../models/User': {
    list: async () => rows.map(withJoins),
    findById: async (id) => { const r = rows.find((x) => x._id === id); return r ? { ...r } : null; },
    findByEmail: async (email, excludeId = null) => rows.find((x) => x.email.toLowerCase() === email.toLowerCase() && x._id !== excludeId) || null,
    managersByIds: async (ids) => ids.filter((id) => managers[id]).map((id) => ({ _id: id, companyId: managers[id].company })),
    create: async (f, ids) => { const r = { _id: `u${++seq}`, ...f, links: ids }; rows.push(r); return { ...r }; },
    update: async (id, f, ids) => { const r = rows.find((x) => x._id === id); if (!r) return null; Object.assign(r, f, { links: ids }); return { ...r }; },
    remove: async (id) => { const i = rows.findIndex((x) => x._id === id); return i < 0 ? null : rows.splice(i, 1)[0]; },
  },
  '../models/Company': { findById: async (id) => (companies[id] ? { _id: id, companyName: companies[id] } : null) },
};
const orig = Module._load;
Module._load = function (req, ...rest) { return stubs[req] || orig.call(this, req, ...rest); };
const c = require(require('path').join(__dirname, '..', 'src', 'controllers', 'user.controller.js'));
const { verifyHash } = require('../src/services/auth.service');
const res = () => { const r = { code: 200 }; r.status = (n) => { r.code = n; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };
const ok = { fullName: 'user', email: 'User@Gmail.com', password: 'secret123', companyId: CO_A, managerIds: [MG_A], addressLabel: 'User', address: 'Bangalore' };

(async () => {
  // validation
  const bad = async (patch, field) => { const x = res(); await c.createUser({ body: { ...ok, ...patch } }, x); assert.strictEqual(x.code, 400, JSON.stringify(patch)); assert.strictEqual(x.body.field, field); };
  await bad({ fullName: '  ' }, 'fullName');
  await bad({ email: 'nope' }, 'email');
  await bad({ password: '' }, 'password');
  await bad({ password: 'short' }, 'password');
  await bad({ companyId: '' }, 'companyId');
  await bad({ managerIds: 'x' }, 'managerIds');
  await bad({ managerIds: ['not-a-uuid'] }, 'managerIds');
  await bad({ addressLabel: ' ' }, 'addressLabel');
  await bad({ address: '' }, 'address');
  await bad({ address: 'x'.repeat(301) }, 'address');
  await bad({ managerIds: [MG_B] }, 'managerIds');   // a manager of another company
  await bad({ managerIds: ['c1b2c3d4-0000-4000-8000-123456789abc'] }, 'managerIds');   // a manager that does not exist
  await bad({ companyId: '9b2c3d4e-0000-4000-8000-123456789abc', managerIds: [] }, 'companyId');
  assert.strictEqual(rows.length, 0, 'nothing was saved');

  // create: hash only, lower case e-mail, company and managers shown
  let r = res(); await c.createUser({ body: ok }, r);
  assert.strictEqual(r.code, 201); assert.strictEqual(r.body.email, 'user@gmail.com'); assert.strictEqual(r.body.companyName, 'Sarayu');
  assert.deepStrictEqual(r.body.managerIds, [MG_A]); assert.strictEqual(r.body.managers[0].fullName, 'Manager');
  assert.ok(!('passwordHash' in r.body) && !JSON.stringify(r.body).includes('secret123'));
  assert.ok(verifyHash('secret123', rows[0].passwordHash));
  const id = r.body._id;

  // a user without managers is fine; duplicate e-mail (any case) is not
  r = res(); await c.createUser({ body: { ...ok, email: 'x@y.com', managerIds: [] } }, r); assert.strictEqual(r.code, 201); assert.deepStrictEqual(r.body.managerIds, []);
  const second = r.body._id;
  r = res(); await c.createUser({ body: { ...ok, email: 'USER@gmail.com' } }, r); assert.strictEqual(r.code, 409); assert.strictEqual(r.body.field, 'email');

  // list / get never show a hash
  r = res(); await c.getUsers({}, r); assert.strictEqual(r.body.length, 2); assert.ok(r.body.every((u) => !('passwordHash' in u)));
  r = res(); await c.getUser({ params: { id } }, r); assert.strictEqual(r.body.fullName, 'user');
  r = res(); await c.getUser({ params: { id: 'nope' } }, r); assert.strictEqual(r.code, 404);

  // edit: empty password keeps the hash, managers change, a new company needs its own managers
  const oldHash = rows[0].passwordHash;
  r = res(); await c.updateUser({ params: { id }, body: { ...ok, password: '', address: 'Mysore', managerIds: [MG_A, MG_A2, MG_A] } }, r);
  assert.strictEqual(r.code, 200); assert.strictEqual(r.body.address, 'Mysore'); assert.deepStrictEqual(r.body.managerIds, [MG_A, MG_A2]); assert.strictEqual(rows[0].passwordHash, oldHash);
  r = res(); await c.updateUser({ params: { id }, body: { ...ok, companyId: CO_B } }, r); assert.strictEqual(r.code, 400, 'managers of company A do not fit company B');
  r = res(); await c.updateUser({ params: { id }, body: { ...ok, companyId: CO_B, managerIds: [MG_B] } }, r); assert.strictEqual(r.code, 200); assert.strictEqual(r.body.companyName, 'Globex');
  r = res(); await c.updateUser({ params: { id }, body: { ...ok, password: 'brandnew99', managerIds: [MG_A] } }, r); assert.strictEqual(r.code, 200); assert.ok(verifyHash('brandnew99', rows[0].passwordHash));
  r = res(); await c.updateUser({ params: { id: 'nope' }, body: ok }, r); assert.strictEqual(r.code, 404);
  r = res(); await c.updateUser({ params: { id: second }, body: ok }, r); assert.strictEqual(r.code, 409, 'cannot take the e-mail of another user');

  // delete
  r = res(); await c.deleteUser({ params: { id } }, r); assert.strictEqual(r.code, 200);
  r = res(); await c.deleteUser({ params: { id } }, r); assert.strictEqual(r.code, 404);
  console.log('user.controller: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
