// The Topology page draws a tree: Network > Group > Node (boxes joined by arrows).
// This file holds everything that is not drawing: the connection rules, the box kinds and how a drawing is saved.
// The server checks the same rules (backend/src/services/topology.js), so it never stores a drawing the editor would refuse.
//
//   Network ──▶ Group ──▶ Node
//   * a Network connects to many Groups, a Group to many Nodes
//   * a Group has exactly one Network above it, a Node belongs to exactly one Group

export const KINDS = ['network', 'group', 'node'];
export const KIND_LABEL = { network: 'Network', group: 'Group', node: 'Node' };

// React Flow gives every node of type "group" its own container look (frame, padding), which a Group box must not have,
// so on the canvas a Group is drawn with the type "topologyGroup". Saved drawings always use the plain kind names.
export const VIEW_TYPE = { network: 'network', group: 'topologyGroup', node: 'node' };
const KIND_OF_VIEW = Object.fromEntries(Object.entries(VIEW_TYPE).map(([kind, view]) => [view, kind]));

export const kindOf = (box) => (box && (KIND_OF_VIEW[box.type] || box.type)) || '';
export const toView = (box) => ({ ...box, type: VIEW_TYPE[box.type] || box.type });

// the saved form of a canvas: only what is kept (no selection, size or drag state).
// Every box carries the ID of the tenant whose drawing it is on (data.tenantId); the server checks it against the tenant of the address.
export function toStored(nodes, edges) {
    return {
        nodes: nodes.map((n) => {
            const data = n.data.tenantId ? { label: n.data.label, tenantId: n.data.tenantId } : { label: n.data.label };
            // a Group keeps the applications created from its + button (the eye of that Group lists only these)
            if (kindOf(n) === 'group' && Array.isArray(n.data.applicationIds) && n.data.applicationIds.length) data.applicationIds = n.data.applicationIds;
            return { id: n.id, type: kindOf(n), position: { x: n.position.x, y: n.position.y }, data };
        }),
        edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? null, targetHandle: e.targetHandle ?? null })),
    };
}
export const serialize = (nodes, edges) => JSON.stringify(toStored(nodes, edges));

// "Group 3": the next free number for this kind (a deleted box never makes two boxes share a name)
export function nextLabel(kind, nodes) {
    const used = new Set(nodes.map((n) => n.data && n.data.label));
    let i = nodes.filter((n) => kindOf(n) === kind).length + 1;
    while (used.has(`${KIND_LABEL[kind]} ${i}`)) i += 1;
    return `${KIND_LABEL[kind]} ${i}`;
}

// Is another box of the same kind already called this (same letters, any case)? Two boxes with one name cannot be told apart in the drop-down.
export function labelTaken(nodes, id, kind, label) {
    const want = String(label || '').trim().toLowerCase();
    return (nodes || []).some((n) => n.id !== id && kindOf(n) === kind && String((n.data && n.data.label) || '').trim().toLowerCase() === want);
}

// A stored or new box gets the tenant of the drawing it is on (boxes saved before this field existed are filled in when the drawing is opened)
export const withTenant = (box, tenantId) => ({ ...box, data: { ...(box.data || {}), tenantId: String(tenantId || '').toLowerCase() } });

// The names shown in the hover menu of each box kind of the panel, sorted by name: { network: [{ id, label, parent }], group: [...], node: [...] }.
// parent is the name of the box above it (the Network of a Group, the Group of a Node), or '' when it is not linked yet.
export function namesByKind(nodes, edges) {
    const out = Object.fromEntries(KINDS.map((k) => [k, []]));
    const label = new Map((nodes || []).map((n) => [n.id, String((n.data && n.data.label) || '')]));
    const parentOf = new Map((edges || []).map((e) => [e.target, e.source]));
    for (const n of nodes || []) {
        const kind = kindOf(n);
        if (!out[kind]) continue;
        out[kind].push({ id: n.id, label: label.get(n.id) || n.id, parent: label.get(parentOf.get(n.id)) || '' });
    }
    for (const k of KINDS) out[k].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }));
    return out;
}

// Returns a sentence when the arrow is not allowed, or null when it is. Takes canvas boxes (any type name) and the arrows already drawn.
export function explainInvalid(source, target, edges) {
    if (!source || !target) return 'Connection point not found.';
    if (source.id === target.id) return 'A box cannot connect to itself.';
    const from = kindOf(source);
    const to = kindOf(target);

    if (from === 'node') return 'Nodes only receive arrows. Start from a Group.';
    if (from === 'network' && to !== 'group') return 'A Network connects to Groups only.';
    if (from === 'group' && to !== 'node') return 'A Group connects down to Nodes only.';

    if (edges.some((e) => e.target === target.id)) {
        return to === 'node' ? 'This Node already belongs to a Group.' : 'This Group is already linked to a Network.';
    }
    return null;
}

// One line for the toast when the server refuses to save
export const saveErrorText = (body) => (body && ((body.details && body.details[0]) || body.error)) || 'Could not save the topology.';

/* ---------- tenants: every tenant has its own drawing ---------- */

export const sameTenant = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();

// The tenants of the dropdown: the list of /api/tenants plus the tenant the dashboard works with (a key of one tenant cannot list tenants,
// but that one tenant is still known). Sorted by name, IDs in lowercase, every tenant once. -> [{ id, name }]
export function tenantOptions(list, inUse) {
    const out = [];
    for (const t of [...(Array.isArray(list) ? list : []), ...(inUse && inUse.id ? [inUse] : [])]) {
        const id = String(t && t.id || '').trim().toLowerCase();
        if (!id) continue;
        const found = out.find((o) => o.id === id);
        if (found) { if (!found.name && t.name) found.name = String(t.name); continue; }
        out.push({ id, name: String(t.name || '') });
    }
    return out.sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id, undefined, { sensitivity: 'base' }));
}

// Which tenant opens first: the one chosen last time (if it still exists), else the tenant the dashboard works with, else the first. -> id or ''
export function pickTenant(options, inUse, stored) {
    const has = (id) => options.some((o) => sameTenant(o.id, id));
    if (stored && has(stored)) return String(stored).toLowerCase();
    if (inUse && inUse.id && has(inUse.id)) return String(inUse.id).toLowerCase();
    return options.length ? options[0].id : '';
}

// "Plant A" or, for a tenant without a name, its ID
export const tenantLabel = (t) => (t && (t.name || t.id)) || '';
