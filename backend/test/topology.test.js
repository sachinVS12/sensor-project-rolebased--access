// Topology page: the Network > Group > Node rules, saving and the tree view, against a fake model. Run: node test/topology.test.js
const Module = require('module');
const assert = require('assert');
const path = require('path');
const src = (...p) => path.join(__dirname, '..', 'src', ...p);

const docs = {};   // key (tenant ID) -> stored document
const model = {
  findByKey: async (key) => docs[key] || null,
  save: async (key, nodes, edges) => { docs[key] = { key, ...(docs[key] || {}), nodes, edges, updatedAt: '2026-12-08T10:00:00.000Z' }; return docs[key]; },
};
const T1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const T2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const orig = Module._load;
Module._load = function (req, ...rest) {
  if (req === '../models/Topology') return model;
  return orig.call(this, req, ...rest);
};

const { sanitizeFlow, buildTree, tenantKey, LIMITS } = require(src('services', 'topology.js'));
const c = require(src('controllers', 'topology.controller.js'));

const box = (id, type, label = id, x = 0, y = 0) => ({ id, type, position: { x, y }, data: { label } });
const arrow = (id, source, target) => ({ id, source, target, sourceHandle: 'out', targetHandle: 'in' });
const mkRes = () => { const r = { code: 200 }; r.status = (n) => { r.code = n; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };
const call = async (fn, req = {}) => { const r = mkRes(); let err = null; await fn(req, r, (e) => { err = e; }); if (err) throw err; return r; };
const errorsOf = (body) => sanitizeFlow(body).errors.join(' | ');

(async () => {
  const good = {
    nodes: [box('n1', 'network', ' Plant '), box('g1', 'group', 'Line A'), box('g2', 'group', 'Line B'), box('d1', 'node', 'Sensor 1'), box('d2', 'node', 'Sensor 2')],
    edges: [arrow('e1', 'n1', 'g1'), arrow('e2', 'n1', 'g2'), arrow('e3', 'g1', 'd1'), arrow('e4', 'g1', 'd2')],
  };

  // ── a valid drawing is accepted; only the known fields are kept, labels are trimmed
  let r = sanitizeFlow({ ...good, extra: 1, nodes: good.nodes.map((n) => ({ ...n, selected: true, measured: { width: 1 } })) });
  assert.deepStrictEqual(r.errors, []);
  assert.strictEqual(r.value.nodes[0].data.label, 'Plant');
  assert.deepStrictEqual(Object.keys(r.value.nodes[0]).sort(), ['data', 'id', 'position', 'type']);
  assert.deepStrictEqual(Object.keys(r.value.edges[0]).sort(), ['id', 'source', 'sourceHandle', 'target', 'targetHandle']);
  assert.deepStrictEqual(sanitizeFlow({ nodes: [], edges: [] }).value, { nodes: [], edges: [] }, 'an empty drawing is fine');
  // boxes without arrows are fine (a Group may wait for its Network, a Network may have no Groups yet)
  assert.deepStrictEqual(sanitizeFlow({ nodes: [box('g1', 'group'), box('d1', 'node')], edges: [] }).errors, []);

  // ── the connection rules
  assert.match(errorsOf({ nodes: [box('n1', 'network'), box('d1', 'node')], edges: [arrow('e', 'n1', 'd1')] }), /network → node is not allowed/);
  assert.match(errorsOf({ nodes: [box('g1', 'group'), box('n1', 'network')], edges: [arrow('e', 'g1', 'n1')] }), /group → network is not allowed/);
  assert.match(errorsOf({ nodes: [box('d1', 'node'), box('g1', 'group')], edges: [arrow('e', 'd1', 'g1')] }), /node → group is not allowed/);
  assert.match(errorsOf({ nodes: [box('n1', 'network'), box('n2', 'network')], edges: [arrow('e', 'n1', 'n2')] }), /network → network is not allowed/);
  assert.match(errorsOf({ nodes: [box('g1', 'group'), box('g2', 'group')], edges: [arrow('e', 'g1', 'g2')] }), /group → group is not allowed/);
  assert.match(errorsOf({ nodes: [box('n1', 'network'), box('g1', 'group')], edges: [arrow('e', 'g1', 'g1')] }), /group → group is not allowed/, 'a box cannot connect to itself');
  // one parent only
  assert.match(errorsOf({ nodes: [box('n1', 'network'), box('n2', 'network'), box('g1', 'group', 'Line A')], edges: [arrow('e1', 'n1', 'g1'), arrow('e2', 'n2', 'g1')] }), /Group "Line A" has more than one parent/);
  assert.match(errorsOf({ nodes: [box('g1', 'group'), box('g2', 'group'), box('d1', 'node', 'S')], edges: [arrow('e1', 'g1', 'd1'), arrow('e2', 'g2', 'd1')] }), /Node "S" has more than one parent/);

  // ── malformed input
  assert.strictEqual(sanitizeFlow(undefined).shape, true);
  assert.strictEqual(sanitizeFlow({ nodes: {}, edges: [] }).shape, true);
  assert.strictEqual(sanitizeFlow({ nodes: [] }).shape, true);
  assert.match(errorsOf({ nodes: [box('n1', 'router')], edges: [] }), /Unknown box type "router"/);
  assert.match(errorsOf({ nodes: [box('n1', 'network'), box('n1', 'group')], edges: [] }), /used twice/);
  assert.match(errorsOf({ nodes: [null, 'x', { type: 'network' }, box('', 'network'), box('x'.repeat(LIMITS.id + 1), 'network')], edges: [] }), /no valid id/);
  assert.match(errorsOf({ nodes: [{ id: 'n1', type: 'network', data: { label: 'a' } }], edges: [] }), /no valid position/);
  assert.match(errorsOf({ nodes: [box('n1', 'network', 'a', NaN, 0)], edges: [] }), /no valid position/);
  assert.match(errorsOf({ nodes: [box('n1', 'network', 'a', 0, '5')], edges: [] }), /no valid position/);
  assert.match(errorsOf({ nodes: [box('n1', 'network', 'a', 1e7, 0)], edges: [] }), /no valid position/);
  assert.match(errorsOf({ nodes: [box('n1', 'network', '   ')], edges: [] }), /needs a name/);
  assert.match(errorsOf({ nodes: [{ id: 'n1', type: 'network', position: { x: 0, y: 0 } }], edges: [] }), /needs a name/);
  assert.match(errorsOf({ nodes: [box('n1', 'network', 'x'.repeat(LIMITS.label + 1))], edges: [] }), /at most 100 characters/);
  assert.match(errorsOf({ nodes: [box('n1', 'network')], edges: [{ id: 'e', source: 'n1', target: 'ghost' }] }), /missing box/);
  assert.match(errorsOf({ nodes: [box('n1', 'network'), box('g1', 'group')], edges: [{ source: 'n1', target: 'g1' }] }), /no valid id, source or target/);
  assert.match(errorsOf({ nodes: [box('n1', 'network'), box('g1', 'group'), box('g2', 'group')], edges: [arrow('e', 'n1', 'g1'), arrow('e', 'n1', 'g2')] }), /Arrow id "e" is used twice/);
  assert.match(errorsOf({ nodes: Array.from({ length: LIMITS.nodes + 1 }, (_, i) => box(`n${i}`, 'network')), edges: [] }), /At most 500 boxes/);
  assert.match(errorsOf({ nodes: [], edges: Array.from({ length: LIMITS.edges + 1 }, (_, i) => arrow(`e${i}`, 'a', 'b')) }), /At most 1000 arrows/);
  // a prototype-looking id is just a string
  assert.deepStrictEqual(sanitizeFlow({ nodes: [box('__proto__', 'network')], edges: [] }).errors, []);
  // at most 10 messages, however broken the drawing is
  assert.strictEqual(sanitizeFlow({ nodes: Array.from({ length: 50 }, () => null), edges: [] }).errors.length, 10);
  // odd handles are dropped, not stored
  const odd = sanitizeFlow({ nodes: [box('n1', 'network'), box('g1', 'group')], edges: [{ id: 'e', source: 'n1', target: 'g1', sourceHandle: { x: 1 }, targetHandle: 'h'.repeat(50) }] });
  assert.deepStrictEqual([odd.value.edges[0].sourceHandle, odd.value.edges[0].targetHandle], [null, null]);

  // ── the tree
  assert.deepStrictEqual(buildTree(good), [{
    id: 'n1', name: 'Plant',
    groups: [{ id: 'g1', name: 'Line A', nodes: [{ id: 'd1', name: 'Sensor 1' }, { id: 'd2', name: 'Sensor 2' }] }, { id: 'g2', name: 'Line B', nodes: [] }],
  }].map((t) => ({ ...t, name: ' Plant ' })));
  assert.deepStrictEqual(buildTree({ nodes: [], edges: [] }), []);
  assert.deepStrictEqual(buildTree({}), []);
  assert.strictEqual(buildTree({ nodes: [box('n1', 'network'), box('n2', 'network')], edges: [] }).length, 2, 'every Network is a root');

  // ── the tenant of the address
  assert.strictEqual(tenantKey(T1.toUpperCase()), T1, 'an ID in capitals is the same tenant');
  assert.strictEqual(tenantKey(` ${T1} `), T1);
  for (const bad of ['', 'default', '123', T1 + 'x', T1.slice(1), 'aaaaaaaa-0000-4000-8000-00000000000g', undefined, null, '../etc']) assert.strictEqual(tenantKey(bad), null, `${bad} is not a tenant ID`);

  // ── GET / PUT through the controller, one drawing per tenant
  r = await call(c.getTopology, { params: { tenantId: T1 } });
  assert.deepStrictEqual(r.body, { tenantId: T1, nodes: [], edges: [], updatedAt: null }, 'empty until the first save');

  r = await call(c.putTopology, { params: { tenantId: T1 }, body: good });
  assert.strictEqual(r.code, 200);
  assert.strictEqual(r.body.ok, true);
  assert.strictEqual(r.body.tenantId, T1);
  assert.strictEqual(r.body.savedAt, '2026-12-08T10:00:00.000Z');
  assert.strictEqual(docs[T1].key, T1);
  assert.strictEqual(docs[T1].nodes.length, 5);
  assert.strictEqual(docs[T1].nodes[0].data.label, 'Plant', 'the stored label is the trimmed one');

  r = await call(c.getTopology, { params: { tenantId: T1.toUpperCase() } });
  assert.strictEqual(r.body.tenantId, T1);
  assert.strictEqual(r.body.nodes.length, 5);
  assert.strictEqual(r.body.edges.length, 4);

  // ── every box is tied to the tenant of the drawing (data.tenantId)
  assert.ok(docs[T1].nodes.every((n) => n.data.tenantId === T1), 'saved boxes carry the tenant of the address');
  assert.ok(r.body.nodes.every((n) => n.data.tenantId === T1), 'the answer carries it too (also for drawings saved before the field existed)');
  const mine = (id) => ({ ...box(id, 'network'), data: { label: id, tenantId: T1.toUpperCase() } });
  assert.deepStrictEqual(sanitizeFlow({ nodes: [mine('n1')], edges: [] }, T1).errors, [], 'the same tenant (any case) is accepted');
  assert.strictEqual(sanitizeFlow({ nodes: [box('n1', 'network')], edges: [] }, T1).value.nodes[0].data.tenantId, T1, 'a box without the field gets the tenant');
  assert.match(sanitizeFlow({ nodes: [{ ...box('n1', 'network'), data: { label: 'x', tenantId: T2 } }], edges: [] }, T1).errors.join(' '), /belongs to another tenant/);
  r = await call(c.putTopology, { params: { tenantId: T1 }, body: { nodes: [{ ...box('n1', 'network'), data: { label: 'x', tenantId: T2 } }], edges: [] } });
  assert.strictEqual(r.code, 422, 'a box of another tenant is refused');
  assert.strictEqual(docs[T1].nodes.length, 5, 'and nothing was stored');

  // another tenant has its own drawing; saving one never touches the other
  r = await call(c.getTopology, { params: { tenantId: T2 } });
  assert.deepStrictEqual(r.body.nodes, [], 'tenant 2 starts empty');
  r = await call(c.putTopology, { params: { tenantId: T2 }, body: { nodes: [box('n9', 'network', 'Other site')], edges: [] } });
  assert.strictEqual(r.code, 200);
  assert.strictEqual(docs[T1].nodes.length, 5, 'tenant 1 is untouched');
  assert.strictEqual(docs[T2].nodes[0].data.label, 'Other site');
  assert.strictEqual(Object.keys(docs).length, 2);
  r = await call(c.getTopology, { params: { tenantId: T1 } });
  assert.strictEqual(r.body.nodes.length, 5);

  // a tenant ID that is not a UUID is refused before anything is read or written
  for (const fn of [c.getTopology, c.putTopology, c.getTree]) {
    r = await call(fn, { params: { tenantId: 'default' }, body: good });
    assert.strictEqual(r.code, 400);
    assert.strictEqual(r.body.error, 'Invalid tenant ID');
  }
  assert.strictEqual(Object.keys(docs).length, 2, 'no document was made for a bad ID');

  const before = JSON.stringify(docs);
  r = await call(c.putTopology, { params: { tenantId: T1 }, body: { nodes: [box('n1', 'network'), box('d1', 'node')], edges: [arrow('e', 'n1', 'd1')] } });
  assert.strictEqual(r.code, 422);
  assert.strictEqual(r.body.error, 'Invalid topology');
  assert.match(r.body.details[0], /network → node/);
  r = await call(c.putTopology, { params: { tenantId: T1 }, body: { nodes: 'x' } });
  assert.strictEqual(r.code, 400);
  assert.match(r.body.error, /"nodes" and "edges"/);
  r = await call(c.putTopology, { params: { tenantId: T1 } });
  assert.strictEqual(r.code, 400);
  assert.strictEqual(JSON.stringify(docs), before, 'a refused drawing never changes what is stored');

  r = await call(c.getTree, { params: { tenantId: T1 } });
  assert.strictEqual(r.body[0].groups[0].nodes.length, 2);
  r = await call(c.getTree, { params: { tenantId: T2 } });
  assert.deepStrictEqual(r.body.map((n) => n.name), ['Other site']);

  // a database error goes to the error handler (no stack trace to the client)
  const boom = new Error('db down');
  model.findByKey = async () => { throw boom; };
  await assert.rejects(call(c.getTopology, { params: { tenantId: T1 } }), /db down/);

  // ── the applications of a Group (its + button): kept for a Group only, lowercase, once each; a bad list is refused
  {
    const A1 = 'bbbbbbbb-0000-4000-8000-000000000001';
    const A2 = 'bbbbbbbb-0000-4000-8000-000000000002';
    const g = { ...box('g1', 'group', 'Group 1'), data: { label: 'Group 1', applicationIds: [A1.toUpperCase(), A2, A1] } };
    let s = sanitizeFlow({ nodes: [g, box('n1', 'network', 'Network 1')], edges: [] }, T1);
    assert.deepStrictEqual(s.errors, []);
    assert.deepStrictEqual(s.value.nodes[0].data.applicationIds, [A1, A2], 'lowercase, once each');
    assert.strictEqual(s.value.nodes[0].data.tenantId, T1);
    const onNetwork = { ...box('n2', 'network', 'Network 2'), data: { label: 'Network 2', applicationIds: [A1] } };
    s = sanitizeFlow({ nodes: [onNetwork], edges: [] }, T1);
    assert.ok(!('applicationIds' in s.value.nodes[0].data), 'only a Group has applications');
    s = sanitizeFlow({ nodes: [{ ...box('g2', 'group', 'Group 2'), data: { label: 'Group 2', applicationIds: [] } }], edges: [] }, T1);
    assert.ok(!('applicationIds' in s.value.nodes[0].data), 'an empty list is not stored');
    for (const bad of ['x', [123], ['not-an-id'], Array(LIMITS.applications + 1).fill(A1)]) {
      s = sanitizeFlow({ nodes: [{ ...box('g3', 'group', 'Group 3'), data: { label: 'Group 3', applicationIds: bad } }], edges: [] }, T1);
      assert.ok(s.errors.length, 'a bad list is refused');
    }
    console.log('ok  applications of a Group');
  }

  console.log('topology (server): all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
