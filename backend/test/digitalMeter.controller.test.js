// Digital Meters page API: create / edit / delete a meter. Run: node test/digitalMeter.controller.test.js
const Module = require('module'); const assert = require('assert');

let rows = [];
let seq = 0;
const stubs = {
  '../models/DigitalMeter': {
    list: async () => rows.map((r) => ({ ...r })),
    findById: async (id) => { const r = rows.find((x) => x._id === id); return r ? { ...r } : null; },
    findByName: async (n, excludeId = null) => rows.find((x) => x.meterName.toLowerCase() === n.toLowerCase() && x._id !== excludeId) || null,
    findByMeterId: async (n, excludeId = null) => rows.find((x) => x.meterId.toLowerCase() === n.toLowerCase() && x._id !== excludeId) || null,
    create: async (f) => { const r = { _id: `m${++seq}`, ...f }; rows.push(r); return { ...r }; },
    update: async (id, f) => { const r = rows.find((x) => x._id === id); if (!r) return null; Object.assign(r, f); return { ...r }; },
    remove: async (id) => { const i = rows.findIndex((x) => x._id === id); return i < 0 ? null : rows.splice(i, 1)[0]; },
  },
};
const orig = Module._load;
Module._load = function (req, ...rest) { return stubs[req] || orig.call(this, req, ...rest); };
const c = require(require('path').join(__dirname, '..', 'src', 'controllers', 'digitalMeter.controller.js'));
const res = () => { const r = { code: 200 }; r.status = (n) => { r.code = n; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };

(async () => {
  // validation
  const bad = [
    {}, { meterName: '  ', meterId: 'A1' }, { meterName: 'M', meterId: '' }, { meterName: 'x'.repeat(101), meterId: 'A1' }, { meterName: 'M', meterId: 'x'.repeat(51) },
    { meterName: 'M', meterId: 'A1', location: 'x'.repeat(201) }, { meterName: 'M', meterId: 'A1', notes: 'x'.repeat(501) },
    { meterName: 'M', meterId: 'A1', meterType: 'Steam' }, { meterName: 'M', meterId: 'A1', status: 'broken' }, { meterName: { $ne: '' }, meterId: 'A1' }, { meterName: 'M', meterId: 5 },
  ];
  for (const body of bad) { const r = res(); await c.createMeter({ body }, r); assert.strictEqual(r.code, 400, JSON.stringify(body)); }
  assert.strictEqual(rows.length, 0, 'nothing saved for a bad form');

  // create: defaults, trimmed text
  let r = res(); await c.createMeter({ body: { meterName: '  Main Incomer  ', meterId: ' EM-001 ' } }, r);
  assert.strictEqual(r.code, 201);
  assert.deepStrictEqual({ ...r.body, _id: undefined }, { _id: undefined, meterName: 'Main Incomer', meterId: 'EM-001', meterType: 'Electricity', location: '', status: 'active', notes: '' });
  const first = r.body._id;
  r = res(); await c.createMeter({ body: { meterName: 'Water Line', meterId: 'WM-7', meterType: 'Water', location: 'Plant 1', status: 'inactive', notes: 'spare' } }, r);
  assert.strictEqual(r.code, 201); assert.strictEqual(r.body.meterType, 'Water'); assert.strictEqual(r.body.status, 'inactive');
  const second = r.body._id;

  // duplicates (any case): the name and the meter ID are each unique
  r = res(); await c.createMeter({ body: { meterName: 'MAIN INCOMER', meterId: 'zz' } }, r); assert.strictEqual(r.code, 409); assert.strictEqual(r.body.field, 'meterName');
  r = res(); await c.createMeter({ body: { meterName: 'Other', meterId: 'em-001' } }, r); assert.strictEqual(r.code, 409); assert.strictEqual(r.body.field, 'meterId');
  // a database that caught the duplicate itself (a race) answers 409 too
  const real = stubs['../models/DigitalMeter'].create;
  stubs['../models/DigitalMeter'].create = async () => { const e = new Error('dup'); e.code = '23505'; e.constraint = 'digital_meters_meter_id_lower_idx'; throw e; };
  r = res(); await c.createMeter({ body: { meterName: 'Race', meterId: 'R1' } }, r); assert.strictEqual(r.code, 409); assert.strictEqual(r.body.field, 'meterId');
  stubs['../models/DigitalMeter'].create = async () => { const e = new Error('dup'); e.code = '23505'; e.constraint = 'digital_meters_name_lower_idx'; throw e; };
  r = res(); await c.createMeter({ body: { meterName: 'Race', meterId: 'R1' } }, r); assert.strictEqual(r.code, 409); assert.strictEqual(r.body.field, 'meterName');
  stubs['../models/DigitalMeter'].create = real;

  // list / get
  r = res(); await c.getMeters({}, r); assert.strictEqual(r.body.length, 2);
  r = res(); await c.getMeter({ params: { id: first } }, r); assert.strictEqual(r.body.meterName, 'Main Incomer');
  r = res(); await c.getMeter({ params: { id: 'nope' } }, r); assert.strictEqual(r.code, 404);

  // edit: keeps its own name / ID, refuses another meter's, 404 for an unknown one
  r = res(); await c.updateMeter({ params: { id: first }, body: { meterName: 'Main Incomer', meterId: 'EM-001', location: 'Panel 3', meterType: 'Electricity', status: 'active' } }, r);
  assert.strictEqual(r.code, 200); assert.strictEqual(r.body.location, 'Panel 3');
  r = res(); await c.updateMeter({ params: { id: first }, body: { meterName: 'water line', meterId: 'EM-001' } }, r); assert.strictEqual(r.code, 409); assert.strictEqual(r.body.field, 'meterName');
  r = res(); await c.updateMeter({ params: { id: first }, body: { meterName: 'Main Incomer', meterId: 'WM-7' } }, r); assert.strictEqual(r.code, 409); assert.strictEqual(r.body.field, 'meterId');
  r = res(); await c.updateMeter({ params: { id: 'nope' }, body: { meterName: 'A', meterId: 'B' } }, r); assert.strictEqual(r.code, 404);
  r = res(); await c.updateMeter({ params: { id: first }, body: { meterName: '', meterId: 'EM-001' } }, r); assert.strictEqual(r.code, 400);

  // delete
  r = res(); await c.deleteMeter({ params: { id: second } }, r); assert.strictEqual(r.code, 200); assert.strictEqual(rows.length, 1);
  r = res(); await c.deleteMeter({ params: { id: second } }, r); assert.strictEqual(r.code, 404);

  // a database error answers 500 JSON
  stubs['../models/DigitalMeter'].list = async () => { throw new Error('db down'); };
  const quiet = console.error; console.error = () => {};
  r = res(); await c.getMeters({}, r); console.error = quiet; assert.strictEqual(r.code, 500);

  console.log('digital meters: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
