// Topology page: connection rules, saved form and labels (no browser needed). Run: node test/topology.test.js
import assert from 'node:assert';
import { createRequire } from 'node:module';
import { KINDS, VIEW_TYPE, kindOf, toView, withTenant, labelTaken, toStored, serialize, nextLabel, explainInvalid, saveErrorText, sameTenant, tenantOptions, pickTenant, tenantLabel, namesByKind } from '../src/utils/topology.js';
import { PAGE_PATHS, PAGE_TITLES, resolveRoute, breadcrumbsFor } from '../src/utils/routes.js';

const server = createRequire(import.meta.url)('../../backend/src/services/topology.js');
const box = (id, kind, label = id) => toView({ id, type: kind, position: { x: 1, y: 2 }, data: { label } });
const edge = (id, source, target) => ({ id, source, target });

// ---- kinds: the frontend and the server know the same ones
assert.deepStrictEqual(KINDS, server.KINDS, 'same box kinds as backend/src/services/topology.js');
assert.strictEqual(VIEW_TYPE.group, 'topologyGroup', 'a Group is not drawn as a React Flow "group" node');
for (const k of KINDS) assert.strictEqual(kindOf(box('x', k)), k, `${k} survives the trip to the canvas`);
assert.strictEqual(kindOf(null), '');

// ---- the rules
const net = box('n1', 'network'); const grp = box('g1', 'group'); const grp2 = box('g2', 'group'); const dev = box('d1', 'node'); const net2 = box('n2', 'network');
assert.strictEqual(explainInvalid(net, grp, []), null, 'Network -> Group');
assert.strictEqual(explainInvalid(grp, dev, []), null, 'Group -> Node');
assert.strictEqual(explainInvalid(net, grp2, [edge('e', 'n1', 'g1')]), null, 'a Network has many Groups');
assert.strictEqual(explainInvalid(grp, box('d2', 'node'), [edge('e', 'g1', 'd1')]), null, 'a Group has many Nodes');
assert.match(explainInvalid(net, dev, []), /Groups only/);
assert.match(explainInvalid(net, net2, []), /Groups only/);
assert.match(explainInvalid(grp, grp2, []), /Nodes only/);
assert.match(explainInvalid(grp, net, []), /Nodes only/);
assert.match(explainInvalid(dev, grp, []), /Nodes only receive/);
assert.match(explainInvalid(net, net, []), /itself/);
assert.match(explainInvalid(net, grp, [edge('e', 'n2', 'g1')]), /already linked to a Network/);
assert.match(explainInvalid(grp, dev, [edge('e', 'g2', 'd1')]), /already belongs to a Group/);
assert.match(explainInvalid(null, grp, []), /not found/);

// ---- every drawing the editor allows is accepted by the server, and every refusal matches
const kinds = [net, net2, grp, grp2, dev, box('d2', 'node')];
for (const a of kinds) for (const b of kinds) {
    const ui = explainInvalid(a, b, []) === null;
    const stored = toStored([a, b].filter((x, i, l) => l.indexOf(x) === i), [edge('e', a.id, b.id)]);
    const srv = server.sanitizeFlow(stored).errors.length === 0;
    assert.strictEqual(ui, srv, `${kindOf(a)} -> ${kindOf(b)}: editor and server agree`);
}

// ---- the saved form
const nodes = [{ ...net, selected: true, measured: { width: 224 }, dragging: true }, grp];
const stored = toStored(nodes, [{ id: 'e1', source: 'n1', target: 'g1', sourceHandle: 'out', targetHandle: 'in', markerEnd: {}, selected: true }]);
assert.deepStrictEqual(stored.nodes[1], { id: 'g1', type: 'group', position: { x: 1, y: 2 }, data: { label: 'g1' } }, 'saved with the plain kind, not the canvas type');
assert.deepStrictEqual(Object.keys(stored.edges[0]), ['id', 'source', 'target', 'sourceHandle', 'targetHandle']);
assert.strictEqual(toStored([], [edge('e', 'a', 'b')]).edges[0].sourceHandle, null);
assert.strictEqual(serialize(nodes, []), JSON.stringify(toStored(nodes, [])));
assert.strictEqual(serialize([{ ...net, selected: false }], []), serialize([{ ...net, selected: true }], []), 'selecting a box is not a change to save');
assert.strictEqual(server.sanitizeFlow(stored).errors.length, 0, 'the server accepts what the page saves');
assert.deepStrictEqual(toView({ id: 'x', type: 'group' }).type, 'topologyGroup');
assert.strictEqual(toView({ id: 'x', type: 'weird' }).type, 'weird');

// ---- names
assert.strictEqual(nextLabel('group', []), 'Group 1');
assert.strictEqual(nextLabel('network', [box('a', 'group', 'Group 1')]), 'Network 1');
assert.strictEqual(nextLabel('group', [box('a', 'group', 'Group 1'), box('b', 'group', 'Group 2')]), 'Group 3');
assert.strictEqual(nextLabel('group', [box('b', 'group', 'Group 2')]), 'Group 3', 'after deleting Group 1 the new one does not repeat "Group 2"');
assert.strictEqual(nextLabel('node', [box('a', 'node', 'Node 2'), box('b', 'node', 'Kitchen')]), 'Node 3');

// ---- messages
assert.strictEqual(saveErrorText({ error: 'Invalid topology', details: ['first', 'second'] }), 'first');
assert.strictEqual(saveErrorText({ error: 'boom' }), 'boom');
assert.strictEqual(saveErrorText(null), 'Could not save the topology.');

// ---- tenants
const A = 'aaaaaaaa-0000-4000-8000-00000000000a'; const B = 'bbbbbbbb-0000-4000-8000-00000000000b'; const C = 'cccccccc-0000-4000-8000-00000000000c';
assert.ok(sameTenant(A, A.toUpperCase()));
assert.ok(!sameTenant(A, B));
let opts = tenantOptions([{ id: B, name: 'plant b' }, { id: A, name: 'Plant A' }], null);
assert.deepStrictEqual(opts.map((o) => o.name), ['Plant A', 'plant b'], 'sorted by name, any case');
opts = tenantOptions([{ id: A, name: 'Plant A' }], { id: A.toUpperCase(), name: 'Plant A' });
assert.strictEqual(opts.length, 1, 'the tenant in use is not listed twice');
opts = tenantOptions([], { id: C, name: 'Only mine' });
assert.deepStrictEqual(opts, [{ id: C, name: 'Only mine' }], 'a key of one tenant: only that tenant');
opts = tenantOptions([{ id: A, name: '' }], { id: A, name: 'Named later' });
assert.strictEqual(opts[0].name, 'Named later', 'a missing name is filled in from the tenant in use');
assert.deepStrictEqual(tenantOptions(undefined, undefined), []);
assert.deepStrictEqual(tenantOptions([null, {}, { id: '  ' }], {}), [], 'rows without an ID are dropped');
const two = tenantOptions([{ id: A, name: 'A' }, { id: B, name: 'B' }], { id: B });
assert.strictEqual(pickTenant(two, { id: B }, A.toUpperCase()), A, 'the last choice wins');
assert.strictEqual(pickTenant(two, { id: B }, C), B, 'a tenant that is gone is not picked; the tenant in use is');
assert.strictEqual(pickTenant(two, null, null), A, 'else the first');
assert.strictEqual(pickTenant(two, { id: C }, ''), A, 'a tenant in use that is not in the list is not picked');
assert.strictEqual(pickTenant([], null, A), '');
assert.strictEqual(tenantLabel({ id: A, name: 'Plant A' }), 'Plant A');
assert.strictEqual(tenantLabel({ id: A, name: '' }), A);
assert.strictEqual(tenantLabel(null), '');

// ---- the page is in the sidebar's address list
assert.strictEqual(PAGE_PATHS.topology, '/admin/topology');
assert.deepStrictEqual(resolveRoute('/Admin/Topology/'), { kind: 'page', page: 'topology' });
assert.deepStrictEqual(breadcrumbsFor(resolveRoute('/admin/topology')), [{ label: 'Dashboard', path: '/admin/dashboard' }, { label: PAGE_TITLES.topology }]);

// ---- the Tenant ID of a box, and unique names
{
    const T = 'aaaaaaaa-0000-4000-8000-00000000000a';
    const tied = toView(withTenant({ id: 'g1', type: 'group', position: { x: 1, y: 2 }, data: { label: 'Line A' } }, T.toUpperCase()));
    assert.strictEqual(tied.data.tenantId, T, 'the tenant ID is kept in lowercase');
    assert.strictEqual(tied.data.label, 'Line A');
    assert.deepStrictEqual(toStored([tied], []).nodes[0].data, { label: 'Line A', tenantId: T }, 'saved with the tenant');
    assert.strictEqual(server.sanitizeFlow(toStored([tied], []), T).errors.length, 0, 'the server accepts it for the same tenant');
    assert.ok(server.sanitizeFlow(toStored([tied], []), 'bbbbbbbb-0000-4000-8000-00000000000b').errors.length > 0, 'and refuses it for another tenant');
    const a = box('g1', 'group', 'Line A'); const b = box('g2', 'group', 'Line B'); const n = box('d1', 'node', 'Line A');
    assert.ok(labelTaken([a, b], 'g2', 'group', ' line a '), 'same name, any case and spaces, is taken');
    assert.ok(!labelTaken([a, b], 'g1', 'group', 'Line A'), 'a box may keep its own name');
    assert.ok(!labelTaken([a, n], 'g1', 'group', 'Line A'), 'names only have to differ inside one kind');
    assert.ok(!labelTaken([a, b], 'g2', 'group', 'Line C'));
}

// ---- the hover menu of the panel: names per kind, sorted, with the box above
{
    const nodes = [box('n1', 'network', 'Network 1'), box('g2', 'group', 'Group 10'), box('g1', 'group', 'Group 2'), box('d1', 'node', 'Node 1')];
    const names = namesByKind(nodes, [edge('e1', 'n1', 'g1'), edge('e2', 'g1', 'd1')]);
    assert.deepStrictEqual(names.network, [{ id: 'n1', label: 'Network 1', parent: '' }]);
    assert.deepStrictEqual(names.group.map((g) => g.label), ['Group 2', 'Group 10'], 'numbers sort as numbers');
    assert.strictEqual(names.group[0].parent, 'Network 1');
    assert.strictEqual(names.group[1].parent, '', 'an unlinked Group has no parent');
    assert.deepStrictEqual(names.node, [{ id: 'd1', label: 'Node 1', parent: 'Group 2' }]);
    assert.deepStrictEqual(namesByKind([], []), { network: [], group: [], node: [] });
}

// the applications of a Group are saved with the Group (and only with a Group); an empty list is not saved
{
    const A = 'bbbbbbbb-0000-4000-8000-000000000001';
    const g = { id: 'g1', type: VIEW_TYPE.group, position: { x: 1, y: 2 }, data: { label: 'Group 1', tenantId: 't', applicationIds: [A] } };
    const net = { id: 'n1', type: 'network', position: { x: 0, y: 0 }, data: { label: 'Network 1', applicationIds: [A] } };
    const empty = { id: 'g2', type: VIEW_TYPE.group, position: { x: 0, y: 0 }, data: { label: 'Group 2', applicationIds: [] } };
    const out = toStored([g, net, empty], []).nodes;
    assert.deepStrictEqual(out[0].data.applicationIds, [A], 'a Group keeps its applications');
    assert.ok(!('applicationIds' in out[1].data), 'a Network has none');
    assert.ok(!('applicationIds' in out[2].data), 'an empty list is not saved');
    assert.notStrictEqual(serialize([g], []), serialize([{ ...g, data: { ...g.data, applicationIds: [] } }], []), 'adding an application is a change (autosave)');
}

console.log('topology (frontend): all checks passed');
