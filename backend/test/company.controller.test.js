// Companies page API: create / edit / delete a company with an allocated network. Run: node test/company.controller.test.js
const Module = require('module'); const assert = require('assert');

const NET_A = '1b2c3d4e-0000-4000-8000-123456789abc';
const NET_B = '2b2c3d4e-0000-4000-8000-123456789abc';
const NET_C = '3b2c3d4e-0000-4000-8000-123456789abc';
let rows = [];
let seq = 0;
const stubs = {
  '../models/Company': {
    list: async () => rows.map((r) => ({ ...r })),
    findById: async (id) => { const r = rows.find((x) => x._id === id); return r ? { ...r } : null; },
    findByNetworkId: async (id, excludeId = null) => rows.find((x) => x.networkId.toLowerCase() === id.toLowerCase() && x._id !== excludeId) || null,
    findByName: async (name, excludeId = null) => rows.find((x) => x.companyName.toLowerCase() === name.toLowerCase() && x._id !== excludeId) || null,
    create: async (f) => { const r = { _id: `c${++seq}`, ...f }; rows.push(r); return { ...r }; },
    update: async (id, f) => { const r = rows.find((x) => x._id === id); if (!r) return null; Object.assign(r, f); return { ...r }; },
    remove: async (id) => { const i = rows.findIndex((x) => x._id === id); return i < 0 ? null : rows.splice(i, 1)[0]; },
  },
  '../services/tenantCredentials': {
    list: async () => [{ tenantId: NET_A, tenantName: 'Plant A' }, { tenantId: NET_B.toUpperCase(), tenantName: 'Plant B' }, { tenantId: NET_C, tenantName: 'Plant C' }],
  },
};
const orig = Module._load;
Module._load = function (req, ...rest) { return stubs[req] || orig.call(this, req, ...rest); };
const c = require(require('path').join(__dirname, '..', 'src', 'controllers', 'company.controller.js'));
const res = () => { const r = { code: 200 }; r.status = (n) => { r.code = n; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };

(async () => {
  // validation
  let r = res(); await c.createCompany({ body: { companyName: '  ', networkId: NET_A } }, r); assert.strictEqual(r.code, 400);
  r = res(); await c.createCompany({ body: { companyName: 'Acme', networkId: '' } }, r); assert.strictEqual(r.code, 400);
  r = res(); await c.createCompany({ body: { companyName: 'x'.repeat(101), networkId: NET_A } }, r); assert.strictEqual(r.code, 400);
  r = res(); await c.createCompany({ body: { companyName: 'Acme', networkId: '9b2c3d4e-0000-4000-8000-123456789abc' } }, r); assert.strictEqual(r.code, 400, 'a network that is not saved is refused');

  // create: the name of the network comes from the server, never from the browser
  r = res(); await c.createCompany({ body: { companyName: '  Acme  ', networkId: NET_A.toUpperCase(), networkName: 'Fake' } }, r);
  assert.strictEqual(r.code, 201); assert.strictEqual(r.body.companyName, 'Acme'); assert.strictEqual(r.body.networkId, NET_A); assert.strictEqual(r.body.networkName, 'Plant A');
  const acme = r.body._id;

  // duplicate name (any case)
  r = res(); await c.createCompany({ body: { companyName: 'ACME', networkId: NET_B } }, r); assert.strictEqual(r.code, 409);

  // one network belongs to ONE company: the same tenant ID for a second company is refused (any upper / lower case), another one is fine
  r = res(); await c.createCompany({ body: { companyName: 'Globex', networkId: NET_A.toUpperCase() } }, r);
  assert.strictEqual(r.code, 409); assert.strictEqual(r.body.field, 'networkId'); assert.match(r.body.error, /tenant ID is already assigned to another company \(Acme\)/);
  assert.strictEqual(rows.length, 1, 'nothing was saved');
  r = res(); await c.createCompany({ body: { companyName: 'Globex', networkId: NET_B } }, r); assert.strictEqual(r.code, 201); assert.strictEqual(r.body.networkName, 'Plant B');
  const globex = r.body._id;

  // list shows all
  r = res(); await c.getCompanies({}, r); assert.strictEqual(r.body.length, 2);

  // edit: new name + other (free) network; own name and own network are not duplicates; another company's name or network is
  r = res(); await c.updateCompany({ params: { id: acme }, body: { companyName: 'Acme Corp', networkId: NET_C } }, r);
  assert.strictEqual(r.code, 200); assert.strictEqual(r.body.companyName, 'Acme Corp'); assert.strictEqual(r.body.networkName, 'Plant C');
  r = res(); await c.updateCompany({ params: { id: acme }, body: { companyName: 'acme corp', networkId: NET_C } }, r); assert.strictEqual(r.code, 200);
  r = res(); await c.updateCompany({ params: { id: acme }, body: { companyName: 'Globex', networkId: NET_C } }, r); assert.strictEqual(r.code, 409); assert.strictEqual(r.body.field, 'companyName');
  r = res(); await c.updateCompany({ params: { id: acme }, body: { companyName: 'Acme Corp', networkId: NET_B } }, r);
  assert.strictEqual(r.code, 409); assert.strictEqual(r.body.field, 'networkId'); assert.match(r.body.error, /\(Globex\)/); assert.strictEqual(rows.find((x) => x._id === acme).networkId, NET_C, 'the company kept its network');
  r = res(); await c.updateCompany({ params: { id: 'nope' }, body: { companyName: 'Z', networkId: NET_A } }, r); assert.strictEqual(r.code, 404);

  // the network Acme left is free again
  r = res(); await c.createCompany({ body: { companyName: 'Initech', networkId: NET_A } }, r); assert.strictEqual(r.code, 201);
  const initech = r.body._id;

  // a company keeps a network that is no longer saved, but cannot be moved to one that is not saved
  rows.find((x) => x._id === globex).networkId = '9b2c3d4e-0000-4000-8000-123456789abc';
  rows.find((x) => x._id === globex).networkName = 'Old plant';
  r = res(); await c.getCompany({ params: { id: globex } }, r); assert.strictEqual(r.body.networkSaved, false); assert.strictEqual(r.body.networkName, 'Old plant');
  r = res(); await c.updateCompany({ params: { id: globex }, body: { companyName: 'Globex Ltd', networkId: '9b2c3d4e-0000-4000-8000-123456789abc' } }, r);
  assert.strictEqual(r.code, 200); assert.strictEqual(r.body.networkName, 'Old plant');
  r = res(); await c.updateCompany({ params: { id: globex }, body: { companyName: 'Globex Ltd', networkId: '8b2c3d4e-0000-4000-8000-123456789abc' } }, r); assert.strictEqual(r.code, 400);

  // delete
  r = res(); await c.deleteCompany({ params: { id: acme } }, r); assert.strictEqual(r.code, 200);
  r = res(); await c.deleteCompany({ params: { id: acme } }, r); assert.strictEqual(r.code, 404);
  r = res(); await c.getCompanies({}, r); assert.strictEqual(r.body.length, 2);
  // deleting a company frees its network
  r = res(); await c.createCompany({ body: { companyName: 'Umbrella', networkId: NET_C } }, r); assert.strictEqual(r.code, 201);
  r = res(); await c.deleteCompany({ params: { id: initech } }, r); assert.strictEqual(r.code, 200);
  r = res(); await c.createCompany({ body: { companyName: 'Hooli', networkId: NET_A } }, r); assert.strictEqual(r.code, 201);

  console.log('company controller: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
