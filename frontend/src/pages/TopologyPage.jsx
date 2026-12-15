import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ReactFlow, ReactFlowProvider, Background, Controls, BackgroundVariant, MarkerType, useNodesState, useEdgesState, useReactFlow } from '@xyflow/react';
import TenantPicker from '../components/topology/TenantPicker';
import TenantEditModal from '../components/topology/TenantEditModal';
import ApplicationModals from '../components/topology/ApplicationModals';
import { noteTenantRename } from '../utils/tenants';
import TopologyPalette, { DRAG_TYPE } from '../components/topology/TopologyPalette';
import { NetworkBox, GroupBox, DeviceBox, TenantContext, TenantEditContext, ApplicationContext } from '../components/topology/TopologyBoxes';
import { KINDS, VIEW_TYPE, kindOf, toView, withTenant, serialize, nextLabel, explainInvalid, saveErrorText, tenantOptions, pickTenant, namesByKind } from '../utils/topology';
import { confirmDialog } from '../utils/confirm';
import { toast } from '../utils/toast';
import { activateCredential } from '../utils/tenantCredentials';
import { lockChirpstack, unlockChirpstack } from '../utils/chirpstackSettings';
import { pageClass, CARD } from '../utils/layout';
import { randomHex } from '../utils/keys';

// Topology page - draw the tree Network > Group > Node.
//   Drag a box from the panel on the right (or click it), then pull from the dot of a box to the dot of another to link them.
//   Every box has a Settings (gear) button: Edit Name or Remove; double-clicking a box removes it (a toast says it is removed). A new name is saved by the autosave
//   and shows in the panel's drop-downs at once. Every box is saved with the Tenant ID of the drawing it is on.
//   Resting the pointer on Network, Group or Node in the panel folds out the names of those boxes; picking one shows it on the canvas.
//   Rules (utils/topology.js, the server checks the same): a Network links to Groups, a Group to Nodes,
//   a Group has one Network above it, a Node belongs to one Group. A refused arrow says why.
//   Every tenant has its own drawing. The dropdown above the canvas lists the tenants saved in Settings > Tenant Keys; choosing one ACTIVATES it
//   (the server makes its saved Tenant ID and API key the ChirpStack connection, admin password needed) and opens its drawing.
//   It opens on the tenant the dashboard works with.
//   The drawing is saved by itself a moment after every change (GET / PUT /api/topology/:tenantId) and can be exported as JSON.

const PANEL_KEY = 'topology-panel-collapsed';
const SAVE_DELAY_MS = 700;

// the box kinds are drawn by these components (a Group has its own canvas type, see utils/topology.js)
const nodeTypes = { [VIEW_TYPE.network]: NetworkBox, [VIEW_TYPE.group]: GroupBox, [VIEW_TYPE.node]: DeviceBox };

const edgeDefaults = {
    type: 'default',
    markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18, color: 'var(--c-muted)' },
};

// the arrows, the connection line and the canvas follow the theme through React Flow's own colour variables
const FLOW = '[--xy-background-color:var(--c-bg)] [--xy-edge-stroke:var(--c-muted)] [--xy-edge-stroke-selected:var(--c-text-2)] [--xy-edge-stroke-width:1.8] [--xy-connectionline-stroke:var(--c-muted)] [--xy-connectionline-stroke-width:1.8] [--xy-controls-button-background-color:var(--c-surface)] [--xy-controls-button-background-color-hover:var(--c-surface-2)] [--xy-controls-button-color:var(--c-text)] [--xy-controls-button-border-color:var(--c-border)] [--xy-controls-box-shadow:0_0_0_1px_var(--c-border),_0_4px_14px_-6px_rgba(0,0,0,0.35)]';

const BTN = 'py-1.5 px-4 font-[inherit] text-[13px] font-semibold rounded-full cursor-pointer border [transition:background-color_0.15s,_border-color_0.15s] disabled:opacity-45 disabled:cursor-default focus-visible:[outline:2px_solid_var(--c-accent)] focus-visible:[outline-offset:2px]';
const BTN_PRIMARY = `${BTN} text-[color:var(--c-on-accent)] bg-[color:var(--c-accent)] border-[color:var(--c-accent)] enabled:hover:bg-[color:var(--c-accent-hover)]`;
const BTN_PLAIN = `${BTN} text-[color:var(--c-text)] bg-[color:var(--c-surface)] border-[color:var(--c-border)] enabled:hover:bg-[color:var(--c-surface-2)] enabled:hover:border-[color:var(--c-border-strong)]`;
const STATUS_TEXT = {
    loading: 'Loading', unsaved: 'Unsaved changes', saving: 'Saving', saved: 'All changes saved',
    offline: 'Server offline, changes stay in this tab', error: 'Not saved', failed: 'Not loaded',
};   // only for screen readers: the Save button shows whether there is something to save

// The browser's random-UUID function only exists on https / localhost, so it broke the page for anyone opening http://<server IP>:port.
// getRandomValues works everywhere: 4 random bytes = 8 hex characters, the same shape as before.
const newId = (prefix) => `${prefix}_${randomHex(4)}`;
const readPanel = () => { try { return localStorage.getItem(PANEL_KEY) !== '0'; } catch { return true; } };   // folded unless the person opened it: more room for the drawing

function Editor({ tenantId, tenantName, slot, onOpenDeviceCreation }) {
    const API = `/api/topology/${tenantId}`;
    const canvas = useRef(null);
    const { screenToFlowPosition, getNode, getNodes, getEdges, fitView } = useReactFlow();
    const [nodes, setNodes, onNodesChange] = useNodesState([]);
    const [edges, setEdges, onEdgesChange] = useEdgesState([]);
    const [status, setStatus] = useState('loading');   // loading | saved | unsaved | saving | offline | error | failed (the drawing could not be loaded)
    const [collapsed, setCollapsed] = useState(readPanel);
    const loaded = useRef(false);        // autosave stays off until the stored drawing has been read, so an empty canvas never replaces it
    const lastSaved = useRef('');        // the text of the drawing the server has
    const latest = useRef('');           // the text of the drawing on the canvas
    const running = useRef(null);        // the save that is on its way, if any
    const [locked, setLocked] = useState(false);   // the lock button of the controls: while it is on, nothing can be moved, linked, added or deleted
    const added = useRef(0);             // boxes added by a click: each one lands a little further, so they do not pile up

    useEffect(() => {
        try { localStorage.setItem(PANEL_KEY, collapsed ? '1' : '0'); } catch { /* storage blocked: the panel just opens folded next time */ }
    }, [collapsed]);

    /* ---------- load ---------- */
    const load = useCallback(async () => {
        setStatus('loading');
        try {
            const res = await fetch(API);
            const flow = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(flow.error || 'Failed to load the topology');
            const stored = { nodes: Array.isArray(flow.nodes) ? flow.nodes : [], edges: Array.isArray(flow.edges) ? flow.edges : [] };
            const viewNodes = stored.nodes.map((n) => toView(withTenant(n, tenantId)));   // every box is tied to this tenant
            const viewEdges = stored.edges.map((e) => ({ ...edgeDefaults, ...e }));
            lastSaved.current = serialize(viewNodes, viewEdges);   // written the way the canvas writes it, so loading never looks like a change
            latest.current = lastSaved.current;
            loaded.current = true;
            setNodes(viewNodes);
            setEdges(viewEdges);
            setStatus('saved');
        } catch (err) {
            loaded.current = false;
            setStatus('failed');
            toast.error(err.message === 'Failed to fetch' ? 'Could not reach the server.' : err.message);
        }
    }, [API, tenantId, setNodes, setEdges]);
    useEffect(() => { load(); }, [load]);

    /* ---------- autosave (a moment after the last change) ---------- */
    // Sends the newest drawing. Returns 'ok', 'refused' (the server said why: an error message is already shown) or 'offline'.
    // A save that is already on its way is waited for (it looks again when it is done, so the newest drawing always goes out last).
    const save = useCallback(() => {
        if (running.current) return running.current;
        const run = async () => {
            try {
                while (latest.current !== lastSaved.current) {
                    const body = latest.current;
                    setStatus('saving');
                    const res = await fetch(API, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body });
                    if (!res.ok) {
                        const err = await res.json().catch(() => ({}));
                        setStatus('error');
                        toast.error(saveErrorText(err));
                        return 'refused';
                    }
                    lastSaved.current = body;
                }
                setStatus('saved');
                return 'ok';
            } catch {
                setStatus('offline');
                return 'offline';
            }
        };
        // The marker is cleared in .finally(), which always runs after it has been set: a save with nothing to send ends at once,
        // and clearing it inside run() would happen before this assignment and leave it set for good (every later save would do nothing).
        const job = run().finally(() => { if (running.current === job) running.current = null; });
        running.current = job;
        return job;
    }, [API]);

    // the Save button: the same save, and the person is told it worked (autosave stays silent)
    const saveNow = async () => {
        const result = await save();
        if (result === 'ok') toast.success('Topology saved successfully.');
        else if (result === 'offline') toast.error('Could not reach the server. The topology was not saved.');
    };

    useEffect(() => {
        if (!loaded.current) return undefined;
        latest.current = serialize(nodes, edges);
        if (latest.current === lastSaved.current) return undefined;
        setStatus((st) => (st === 'saving' ? st : 'unsaved'));
        const t = setTimeout(save, SAVE_DELAY_MS);
        return () => clearTimeout(t);
    }, [nodes, edges, save]);

    // leaving the page (another menu item, closing the tab) inside the delay must not lose the last change
    useEffect(() => {
        const flush = () => {
            if (!loaded.current || latest.current === lastSaved.current) return;
            fetch(API, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: latest.current, keepalive: true }).catch(() => {});
            lastSaved.current = latest.current;
        };
        window.addEventListener('pagehide', flush);
        return () => { window.removeEventListener('pagehide', flush); flush(); };
    }, [API]);

    // The first Network box has the name of the tenant: when the tenant is renamed (Edit Tenant) or the drawing is opened, the box follows,
    // and autosave stores it. One name, edited in one place.
    useEffect(() => {
        if (status === 'loading' || status === 'failed' || !tenantName) return;
        setNodes((nds) => {
            const first = nds.find((n) => kindOf(n) === 'network');
            if (!first || (first.data && first.data.label) === tenantName) return nds;
            return nds.map((n) => (n === first ? { ...n, data: { ...n.data, label: tenantName } } : n));
        });
    }, [tenantName, status, setNodes]);

    // The + and the eye of a Group box: each Group keeps (data.applicationIds) the applications created from its own +, and its eye lists only those.
    const [appModal, setAppModal] = useState(null);   // { mode: 'create' | 'list', groupId } or null
    const groupApplications = (groupId) => {
        const g = getNode(groupId);
        return g && Array.isArray(g.data.applicationIds) ? g.data.applicationIds : [];
    };
    const appActions = useMemo(() => ({
        create: (groupId) => setAppModal({ mode: 'create', groupId }),
        list: (groupId) => setAppModal({ mode: 'list', groupId }),
    }), []);
    const setGroupApplications = useCallback((groupId, change) => {
        setNodes((nds) => nds.map((n) => (n.id === groupId ? { ...n, data: { ...n.data, applicationIds: change(Array.isArray(n.data.applicationIds) ? n.data.applicationIds : []) } } : n)));
    }, [setNodes]);

    // Removing a Network box (by the gear, a double-click or the Delete key) asks first: Confirm removes it, Cancel keeps it.
    const onBeforeDelete = useCallback(async ({ nodes: gone, edges: lost }) => {
        const nets = gone.filter((n) => kindOf(n) === 'network');
        if (!nets.length) return { nodes: gone, edges: lost };
        const groups = lost.filter((e) => nets.some((n) => n.id === e.source)).length;
        const names = nets.map((n) => `"${(n.data && n.data.label) || 'Network'}"`).join(', ');
        const ok = await confirmDialog({
            title: nets.length > 1 ? 'Remove these Networks?' : 'Remove this Network?',
            message: `${names} will be removed from the canvas${groups ? ` together with its ${groups} arrow${groups === 1 ? '' : 's'} to Groups` : ''}.`,
            confirmText: 'Remove',
            cancelText: 'Cancel',
            variant: 'danger',
        });
        return ok ? { nodes: gone, edges: lost } : false;
    }, []);

    /* ---------- arrows ---------- */
    const check = useCallback((c) => explainInvalid(getNode(c.source), getNode(c.target), getEdges()), [getNode, getEdges]);
    const isValidConnection = useCallback((c) => check(c) === null, [check]);

    const onConnect = useCallback((c) => {
        if (check(c)) return;
        setEdges((eds) => [...eds, { ...edgeDefaults, ...c, id: newId('e') }]);
    }, [check, setEdges]);

    // letting go on a box that refuses the arrow says why
    const onConnectEnd = useCallback((_evt, state) => {
        if (state.toNode && state.isValid === false && state.fromNode) {
            const fromTarget = state.fromHandle?.type === 'target';
            const why = explainInvalid(fromTarget ? state.toNode : state.fromNode, fromTarget ? state.fromNode : state.toNode, getEdges());
            if (why) toast.warning(why);
        }
    }, [getEdges]);

    /* ---------- adding boxes ---------- */
    const addBox = useCallback((kind, at) => {
        if (!loaded.current) return;   // the stored drawing is still on its way (or could not be read)
        if (locked) { toast.info('The canvas is locked. Unlock it with the lock button to add boxes.'); return; }
        // one Tenant ID, one Network: the drawing of a tenant has a single Network box (it carries the tenant's name)
        if (kind === 'network' && getNodes().some((n) => kindOf(n) === 'network')) {
            toast.warning('This tenant already has a Network. One Tenant ID has one Network only.');
            return;
        }
        setNodes((nds) => [...nds, toView({
            id: newId(kind),
            type: kind,
            position: { x: at.x - 112, y: at.y - 30 },   // the box is 224 px wide: the drop point is its middle
            // the first Network of a drawing is the tenant itself and carries its name
            data: { label: kind === 'network' && tenantName && !nds.some((n) => kindOf(n) === 'network') ? tenantName : nextLabel(kind, nds), tenantId },
        })]);
    }, [locked, tenantId, tenantName, setNodes, getNodes]);

    const onDragOver = (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; };
    const onDrop = (e) => {
        e.preventDefault();
        const kind = e.dataTransfer.getData(DRAG_TYPE);
        if (KINDS.includes(kind)) addBox(kind, screenToFlowPosition({ x: e.clientX, y: e.clientY }));
    };
    // a click on the panel adds the box in the middle of what is on screen
    const addAtCenter = (kind) => {
        const r = canvas.current.getBoundingClientRect();
        const step = (added.current % 6) * 28;
        added.current += 1;
        const c = screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
        addBox(kind, { x: c.x + step, y: c.y + step });
    };

    /* ---------- the name drop-downs of the panel ---------- */
    // only the names and links count: moving a box does not rebuild the lists
    const namesKey = JSON.stringify([nodes.map((n) => [n.id, n.type, n.data && n.data.label]), edges.map((e) => [e.source, e.target])]);
    const names = useMemo(() => namesByKind(nodes, edges), [namesKey]);   // eslint-disable-line react-hooks/exhaustive-deps

    // a name chosen in a drop-down: that box is selected and brought into view (selection is not saved, so this is no change to the drawing)
    const showBox = useCallback((id) => {
        setNodes((nds) => nds.map((n) => (n.selected === (n.id === id) ? n : { ...n, selected: n.id === id })));
        setEdges((eds) => eds.map((e) => (e.selected ? { ...e, selected: false } : e)));
        requestAnimationFrame(() => fitView({ nodes: [{ id }], duration: 350, maxZoom: 1, padding: 0.6 }));
    }, [setNodes, setEdges, fitView]);

    /* ---------- toolbar ---------- */
    const clearAll = async () => {
        const ok = await confirmDialog({ title: 'Clear the topology?', message: 'Every box and arrow is removed from the canvas.', confirmText: 'Clear', variant: 'danger' });
        if (!ok) return;
        setNodes([]);
        setEdges([]);
    };

    const ready = status !== 'loading' && status !== 'failed';
    const canSave = status === 'unsaved' || status === 'error' || status === 'offline';

    // the status, Save and Clear sit in the bar above the canvas (the page's slot), so nothing floats over the drawing
    const toolbar = (
        <>
            <span className="sr-only" role="status">{STATUS_TEXT[status]}</span>
            <button type="button" className={BTN_PRIMARY} onClick={saveNow} disabled={!canSave}>Save</button>
            <button type="button" className={BTN_PLAIN} onClick={clearAll} disabled={!nodes.length || locked}>Clear</button>
        </>
    );

    return (
        <TenantContext.Provider value={tenantId}>
        <ApplicationContext.Provider value={appActions}>
        <div className="flex flex-1 min-h-0 max-[768px]:flex-col">
            {slot && createPortal(toolbar, slot)}
            <div className="relative flex-1 min-w-0 min-h-0" ref={canvas} onDrop={onDrop} onDragOver={onDragOver}>
                <div className="absolute inset-0">
                    <ReactFlow
                        className={FLOW}
                        nodes={nodes}
                        edges={edges}
                        nodeTypes={nodeTypes}
                        onNodesChange={onNodesChange}
                        onEdgesChange={onEdgesChange}
                        onConnect={onConnect}
                        onBeforeDelete={onBeforeDelete}
                        onConnectEnd={onConnectEnd}
                        isValidConnection={isValidConnection}
                        defaultEdgeOptions={edgeDefaults}
                        deleteKeyCode={['Backspace', 'Delete']}
                        connectionRadius={28}
                        zoomOnDoubleClick={false}   // a double-click on a box removes it; it never zooms the canvas
                        fitView
                        fitViewOptions={{ padding: 0.12, maxZoom: 1 }}
                        minZoom={0.1}
                        proOptions={{ hideAttribution: true }}
                    >
                        <Controls
                            position="bottom-left"
                            fitViewOptions={{ padding: 0.12, maxZoom: 1 }}
                            onInteractiveChange={(interactive) => setLocked(!interactive)}
                        />
                        <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="var(--c-border-strong)" />
                    </ReactFlow>
                </div>

                {ready && !nodes.length && (
                    <div className="absolute inset-0 z-[1] flex flex-col items-center justify-center gap-1.5 pointer-events-none text-center px-4">
                        <strong className="text-[16px] font-semibold text-[color:var(--c-text)]">Start with a Network</strong>
                        <span className="max-w-75 text-[13px] leading-normal text-[color:var(--c-text-2)]">Drag it in from the panel, then add Groups and Nodes beneath it.</span>
                    </div>
                )}

                {status === 'failed' && (
                    <div className="absolute inset-0 z-[7] flex flex-col items-center justify-center gap-3 px-4 text-center bg-[color:color-mix(in_srgb,var(--c-bg)_85%,transparent)]">
                        <strong className="text-[16px] font-semibold text-[color:var(--c-text)]">The saved topology could not be loaded</strong>
                        <span className="max-w-90 text-[13px] leading-normal text-[color:var(--c-text-2)]">Nothing is changed on the server. Check that the backend is running, then try again.</span>
                        <button type="button" className={BTN_PRIMARY} onClick={load}>Try again</button>
                    </div>
                )}
            </div>

            <TopologyPalette collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} onAdd={addAtCenter} names={names} onPick={showBox} />
        </div>
        {appModal && getNode(appModal.groupId) && (
            <ApplicationModals
                key={`${appModal.mode}-${appModal.groupId}`}
                mode={appModal.mode}
                groupName={getNode(appModal.groupId).data.label}
                applicationIds={groupApplications(appModal.groupId)}
                onCreated={(app) => setGroupApplications(appModal.groupId, (ids) => (ids.includes(app.id.toLowerCase()) ? ids : [...ids, app.id.toLowerCase()]))}
                onDeleted={(appId) => setGroupApplications(appModal.groupId, (ids) => ids.filter((x) => x !== String(appId).toLowerCase()))}
                onClose={() => setAppModal(null)}
                onOpenDeviceCreation={onOpenDeviceCreation}
            />
        )}
        </ApplicationContext.Provider>
        </TenantContext.Provider>
    );
}

const BAR = 'relative z-10 flex items-center gap-x-4 gap-y-2 py-2 px-3 border-b border-b-[color:var(--c-border)] max-[768px]:flex-wrap';

export default function TopologyPage({ isCollapsed, onOpenSettings, onOpenDeviceCreation }) {
    const [tenants, setTenants] = useState([]);   // [{ id, name }]: the saved tenants (plus the one in use)
    const [saved, setSaved] = useState([]);       // [{ id, name, credentialId }] from Settings > Tenant Keys
    const [companyByTenant, setCompanyByTenant] = useState({});   // tenant ID -> company name(s) from the Companies page ("A, B" when several share it)
    const [activeId, setActiveId] = useState(''); // the tenant the dashboard works with now
    const [tenantId, setTenantId] = useState('');
    const [phase, setPhase] = useState('loading');   // loading | ready | none (no tenant to draw for)
    const [why, setWhy] = useState('');
    const [slot, setSlot] = useState(null);   // where the editor puts its status, Save and Clear
    const [activating, setActivating] = useState(false);
    const [askFor, setAskFor] = useState(null);   // the saved tenant waiting for the admin password
    const [password, setPassword] = useState('');
    const [pwError, setPwError] = useState('');
    const [editTenant, setEditTenant] = useState(null);   // the tenant open in the Edit Tenant pop-up: { id, name, credentialId }
    const unlockedHere = useRef(false);           // this page opened the Settings lock, so it closes it again on leaving

    useEffect(() => () => { if (unlockedHere.current) lockChirpstack(); }, []);

    // The company that owns each tenant (Companies page), shown in the tenant dropdown. Optional: when the list cannot be read the dropdown shows no company.
    useEffect(() => {
        let alive = true;
        (async () => {
            try {
                const res = await fetch('/api/companies', { cache: 'no-store' });
                const body = await res.json().catch(() => []);
                if (!alive || !res.ok || !Array.isArray(body)) return;
                const names = {};
                for (const c of body) {
                    const id = String(c.networkId || '').toLowerCase();
                    if (!id || !c.companyName) continue;
                    names[id] = names[id] ? `${names[id]}, ${c.companyName}` : c.companyName;
                }
                setCompanyByTenant(names);
            } catch { /* no company names in the dropdown */ }
        })();
        return () => { alive = false; };
    }, []);

    // the tenants: the ones saved in Settings > Tenant Keys (name + ID, no token) and the tenant the dashboard works with (/api/network/active)
    useEffect(() => {
        let alive = true;
        (async () => {
            // only the tenant in use is needed here, so the light endpoint (no ChirpStack calls); both requests go out at once
            const [net, list] = await Promise.all([
                (async () => {
                    try {
                        const res = await fetch('/api/network/active');
                        if (res.ok) return await res.json();
                    } catch { /* handled below: no tenant known */ }
                    return null;
                })(),
                (async () => {
                    try {
                        const res = await fetch('/api/network/saved-tenants', { cache: 'no-store' });
                        const body = await res.json().catch(() => []);
                        if (res.ok && Array.isArray(body)) return body;
                    } catch { toast.error('Could not reach the server.'); }
                    return [];
                })(),
            ]);
            if (!alive) return;
            const inUse = net && net.tenant && net.tenant.id ? net.tenant : null;
            const options = tenantOptions(list, inUse);
            setSaved(list);
            setActiveId(inUse ? String(inUse.id).toLowerCase() : '');
            setTenants(options);
            setTenantId(pickTenant(options, inUse, ''));
            if (!options.length) setWhy(net && !net.enabled ? 'off' : net ? 'empty' : 'server');
            setPhase(options.length ? 'ready' : 'none');
        })();
        return () => { alive = false; };
    }, []);

    // Choosing a tenant activates it: the SERVER copies its saved Tenant ID and API key as the ChirpStack connection (the key never reaches the browser).
    // The drawing switches only after the activation worked.
    const activate = async (t) => {
        setActivating(true);
        const r = await activateCredential(t.credentialId);
        setActivating(false);
        if (r.ok) {
            setAskFor(null); setPassword(''); setPwError('');
            setActiveId(t.id);
            setTenantId(t.id);
            toast.success(`${t.name || 'The tenant'} is now the active tenant.`);
            return;
        }
        if (r.locked) { setAskFor(t); setPwError(''); return; }   // the admin password is needed first
        setAskFor(null);
        toast.error(r.error);
    };

    const choose = (id) => {
        if (id === activeId) { setAskFor(null); setTenantId(id); return; }
        const entry = saved.find((t) => t.id === id);
        if (!entry) { setTenantId(id); return; }   // not saved here: only its drawing opens
        activate(entry);
    };

    const submitPassword = async (e) => {
        e.preventDefault();
        if (!password) { setPwError('Enter the password'); return; }
        setActivating(true);
        const u = await unlockChirpstack(password);
        setPassword('');   // never keep it in the page
        if (!u.ok) { setActivating(false); setPwError(u.error); return; }
        unlockedHere.current = true;
        setActivating(false);
        await activate(askFor);
    };

    const current = tenants.find((t) => t.id === tenantId);

    // Edit Tenant (gear of a box): the pop-up renames the saved tenant; the drop-down and the Network page follow
    const tenantEdit = useMemo(() => ({
        name: current ? current.name : '',
        open: () => {
            if (!current) return;
            const entry = saved.find((t) => t.id === current.id);
            setEditTenant({ id: current.id, name: current.name || '', credentialId: entry ? entry.credentialId : '' });
        },
    }), [current, saved]);
    const tenantRenamed = ({ id, name }) => {
        const apply = (list) => list.map((t) => (t.id === id ? { ...t, name } : t));
        setSaved(apply);
        setTenants((list) => apply(list).sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id, undefined, { sensitivity: 'base' })));
        noteTenantRename(id, name);
        setEditTenant(null);
        toast.success(`Tenant renamed to "${name}".`);
    };
    const tenantsShown = useMemo(
        () => tenants.map((t) => ({ ...t, company: companyByTenant[String(t.id).toLowerCase()] || '' })),
        [tenants, companyByTenant],
    );
    const MESSAGE = {
        off: 'ChirpStack sync is off, so there is no tenant to draw for. Set the ChirpStack address in backend/.env and save a tenant in Settings > Tenant Keys.',
        empty: 'No saved tenant was found. Save a tenant with its API key in Settings > Tenant Keys first.',
        server: 'Could not reach the server, so the tenants could not be loaded. Reload the page to try again.',
    };

    return (
        <div className={pageClass(isCollapsed)}>
            <div className={`${CARD} flex flex-col overflow-hidden h-[calc(100dvh-7.5rem)] min-h-[460px] max-[1024px]:h-[calc(100dvh-6.25rem)] max-[768px]:h-[calc(100dvh-5.75rem)] max-[480px]:h-[calc(100dvh-5.25rem)]`}>
                <div className={BAR}>
                    <div className="flex items-center gap-2.5 flex-1 min-w-0 max-w-2xl max-[768px]:max-w-none max-[768px]:basis-full">
                        <span id="topology-tenant-label" className="shrink-0 text-[13px] font-semibold text-[color:var(--c-text-2)]">Tenant</span>
                        <TenantPicker
                            labelledBy="topology-tenant-label"
                            tenants={tenantsShown}
                            value={tenantId}
                            disabled={phase !== 'ready' || activating}
                            placeholder={phase === 'loading' ? 'Loading…' : 'No tenant'}
                            onChange={choose}
                        />
                        {tenantId && tenantId === activeId && <span className="shrink-0 py-0.5 px-2 rounded-[999px] bg-[color:var(--c-success)] text-white text-[11px] font-bold whitespace-nowrap" title="The dashboard works with this tenant">Active</span>}
                    </div>
                    <div className="ml-auto shrink-0 flex items-center gap-2" ref={setSlot} />
                </div>

                {askFor && (
                    <form onSubmit={submitPassword} noValidate className="relative z-10 flex items-end gap-2 flex-wrap py-2 px-3 border-b border-b-[color:var(--c-border)] bg-[color:var(--c-surface-2)]">
                        <div className="flex-1 min-w-[220px] max-w-[420px]">
                            <label htmlFor="topology-activate-pw" className="block mb-1 text-[12px] font-bold text-[color:var(--c-muted)]">Admin password to activate "{askFor.name || askFor.id}"</label>
                            <input id="topology-activate-pw" className={`block w-full h-9 py-0 px-2.5 m-0 box-border border rounded-[6px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none ${pwError ? 'border-[color:var(--c-danger)]' : 'border-[color:var(--c-border-strong)]'}`} type="password" autoFocus autoComplete="new-password" spellCheck={false} maxLength={1000} placeholder="Enter the password" value={password} onChange={(e) => { setPassword(e.target.value); setPwError(''); }} />
                        </div>
                        <button type="submit" disabled={activating} className={BTN_PRIMARY}>{activating ? 'Checking...' : 'Unlock & activate'}</button>
                        <button type="button" disabled={activating} className={BTN_PLAIN} onClick={() => { setAskFor(null); setPassword(''); setPwError(''); }}>Cancel</button>
                        {pwError && <p className="basis-full m-0 text-[12px] text-[color:var(--c-danger)]" role="alert">{pwError}</p>}
                    </form>
                )}

                {phase === 'ready' && current && (
                    <TenantEditContext.Provider value={tenantEdit}>
                        <ReactFlowProvider key={current.id}>
                            <Editor tenantId={current.id} tenantName={current.name} slot={slot} onOpenDeviceCreation={onOpenDeviceCreation} />
                        </ReactFlowProvider>
                    </TenantEditContext.Provider>
                )}
                {editTenant && <TenantEditModal tenant={editTenant} onClose={() => setEditTenant(null)} onSaved={tenantRenamed} onUnlocked={() => { unlockedHere.current = true; }} />}
                {phase === 'none' && (
                    <div className="flex-1 flex flex-col items-center justify-center gap-3 px-4 text-center">
                        <strong className="text-[16px] font-semibold text-[color:var(--c-text)]">No tenant to draw for</strong>
                        <span className="max-w-110 text-[13px] leading-normal text-[color:var(--c-text-2)]">{MESSAGE[why]}</span>
                        {why === 'off' && onOpenSettings && (
                            <button type="button" className={BTN_PRIMARY} onClick={onOpenSettings}>Open Settings</button>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
