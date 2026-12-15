import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Handle, Position, useReactFlow, useStore } from '@xyflow/react';
import { KIND_LABEL, labelTaken, kindOf } from '../../utils/topology';
import { toast } from '../../utils/toast';

// The three boxes of the Topology page: Network, Group and Node. One component, three colours.
// --k is the colour of the box kind; every other colour comes from the theme, so the boxes follow the Theme Customizer.
//
// Every box has a Settings (gear) button. It opens a small pop-up with "Edit Name" (the name becomes a text field in the box) and "Remove".
// Double-clicking a box removes it too (a toast says it is removed). The pop-up also shows the Tenant ID the box belongs to:
// every box is saved with the ID of the tenant whose drawing it is on (data.tenantId).
// A new name is stored by the page's autosave and shows up in the drop-down of the panel at once (the drop-down is built from the canvas boxes).

// The Tenant ID of the drawing the boxes are on (the Topology page provides it). A rename stamps it on the box again,
// so the name and the Tenant ID of a box are always saved together and the pop-up shows the current ID.
export const TenantContext = createContext('');

// "Edit Tenant" of the page: { name, open() } (null where the boxes are shown without the page). The gear pop-up uses it.
export const TenantEditContext = createContext(null);

// The application pop-ups of the Group box: { create(groupId), list(groupId) } (null where the boxes are shown without the page).
// The "+" of a Group opens the Add application pop-up, the eye opens the list of the applications.
export const ApplicationContext = createContext(null);

export const TONE = {
    network: '[--k:#e58c9b]',
    group: '[--k:#8e92e0]',
    node: '[--k:#5baee8]',
};

const iconProps = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
export const KIND_ICON = {
    network: (
        <svg {...iconProps}>
            <circle cx="12" cy="12" r="9" />
            <path d="M3 12h18M12 3c2.6 2.6 3.9 5.6 3.9 9S14.6 18.4 12 21c-2.6-2.6-3.9-5.6-3.9-9S9.4 5.6 12 3z" />
        </svg>
    ),
    group: (
        <svg {...iconProps}>
            <path d="M12 3 3 8l9 5 9-5-9-5z" />
            <path d="m3 13 9 5 9-5" />
        </svg>
    ),
    node: (
        <svg {...iconProps}>
            <rect x="6" y="6" width="12" height="12" rx="2.5" />
            <path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" />
        </svg>
    ),
};

const BOX = 'group/box relative flex items-center gap-3 py-3 pl-3 text-[color:var(--c-text)] bg-[color:var(--c-surface)] border-[1.5px] rounded-[18px] [transition:background-color_0.18s,_border-color_0.18s,_box-shadow_0.18s] hover:bg-[color:color-mix(in_srgb,var(--k)_14%,var(--c-surface))] hover:border-[color:var(--k)]';
// a Group has two round buttons on its right (+ and eye) instead of the gear, so it is a little wider
const BOX_SIZE = { network: 'w-56 pr-9.5', group: 'w-60 pr-19', node: 'w-56 pr-9.5' };
const APP_BTNS = 'nodrag absolute top-1/2 right-2.5 -translate-y-1/2 flex items-center gap-1.5';
const APP_BTN = 'nodrag grid place-items-center w-6.5 h-6.5 p-0 text-[color:var(--c-text-2)] bg-[color:var(--c-surface-2)] border-none rounded-[50%] cursor-pointer [transition:color_0.15s,_background-color_0.15s] hover:text-white hover:bg-[color:var(--k)] focus-visible:[outline:2px_solid_var(--k)]';
const BOX_IDLE = 'border-[color:color-mix(in_srgb,var(--k)_55%,var(--c-border))] [box-shadow:0_12px_28px_-18px_var(--k)]';
const BOX_SELECTED = 'border-[color:var(--k)] [box-shadow:0_0_0_4px_color-mix(in_srgb,var(--k)_25%,transparent)]';
const ICON = 'grid place-items-center shrink-0 w-10.5 h-10.5 rounded-[13px] text-white bg-[color:var(--k)] [transition:background-color_0.18s,_color_0.18s] group-hover/box:bg-[color:var(--c-surface)] group-hover/box:text-[color:var(--k)] [&_svg]:w-5.5 [&_svg]:h-5.5';
const KIND = 'text-[11px] font-medium text-[color:var(--c-muted)]';
const LABEL = 'text-[14px] font-semibold text-[color:var(--c-text)] whitespace-nowrap overflow-hidden text-ellipsis';
const INPUT = 'nodrag w-32.5 py-0.5 px-1.5 -my-0.75 -mx-1.5 font-[inherit] text-[14px] font-semibold text-[color:var(--c-text)] bg-[color:var(--c-surface)] border border-[color:var(--k)] rounded-[6px] outline-none';
// the Settings (gear) button: always visible, so the box can be configured without hunting for a hover spot
const GEAR = 'nodrag absolute top-1/2 right-2.5 -translate-y-1/2 grid place-items-center w-6.5 h-6.5 p-0 text-[color:var(--c-text-2)] bg-[color:var(--c-surface-2)] border-none rounded-[50%] cursor-pointer [transition:color_0.15s,_background-color_0.15s,_transform_0.25s] hover:text-[color:var(--k)] hover:rotate-45 focus-visible:[outline:2px_solid_var(--k)]';
// the pop-up of the gear: drawn in <body> (the canvas zooms and would scale it); its place comes from the CSS variables --pop-top / --pop-left
const POPUP = 'fixed z-[60] w-52 top-[var(--pop-top)] left-[var(--pop-left)] flex flex-col p-1.5 bg-[color:var(--c-surface)] border border-[color:var(--c-border)] rounded-[14px] [box-shadow:0_18px_40px_-14px_rgba(20,30,60,0.45)]';
const POP_ITEM = 'flex items-center gap-2.5 w-full py-2 px-2.5 text-left font-[inherit] text-[13px] font-semibold text-[color:var(--c-text)] bg-transparent border-none rounded-[10px] cursor-pointer [transition:background-color_0.12s] hover:bg-[color:color-mix(in_srgb,var(--k)_14%,var(--c-surface))] focus-visible:bg-[color:color-mix(in_srgb,var(--k)_14%,var(--c-surface))] focus-visible:outline-none';
// the X of the pop-up: closes it (Esc and a click outside close it too)
const POP_CLOSE = 'grid place-items-center shrink-0 w-6 h-6 p-0 text-[color:var(--c-text-2)] bg-[color:var(--c-surface-2)] border-none rounded-[50%] cursor-pointer [transition:color_0.15s,_background-color_0.15s] hover:text-[color:var(--c-danger)] hover:bg-[color:color-mix(in_srgb,var(--c-danger)_12%,var(--c-surface))] focus-visible:[outline:2px_solid_var(--k)]';
const POP_DANGER = 'flex items-center gap-2.5 w-full py-2 px-2.5 text-left font-[inherit] text-[13px] font-semibold text-[color:var(--c-danger)] bg-transparent border-none rounded-[10px] cursor-pointer [transition:background-color_0.12s] hover:bg-[color:color-mix(in_srgb,var(--c-danger)_12%,var(--c-surface))] focus-visible:bg-[color:color-mix(in_srgb,var(--c-danger)_12%,var(--c-surface))] focus-visible:outline-none';
// the connection points: the colour of the kind, green while a valid target is hovered, red for a refused one
const HANDLE = 'w-3 h-3 bg-[color:var(--k)] border-[2.5px] border-[color:var(--c-surface)] [box-shadow:0_0_0_1px_var(--k),_0_2px_6px_rgba(30,40,80,0.25)] [transition:box-shadow_0.15s,_background-color_0.15s] hover:cursor-crosshair hover:[box-shadow:0_0_0_1px_var(--k),_0_0_0_6px_color-mix(in_srgb,var(--k)_25%,transparent)] [&.connectingfrom]:[box-shadow:0_0_0_1px_var(--k),_0_0_0_6px_color-mix(in_srgb,var(--k)_25%,transparent)] [&.connectingto.valid]:bg-[#4fbf8b] [&.connectingto:not(.valid)]:bg-[#e08a8a]';

const svgProps = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const GearIcon = () => (
    <svg {...svgProps} width="15" height="15">
        <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
        <circle cx="12" cy="12" r="3" />
    </svg>
);
const PlusIcon = () => (
    <svg {...svgProps} width="15" height="15" strokeWidth="2.4"><path d="M12 5v14" /><path d="M5 12h14" /></svg>
);
const EyeIcon = () => (
    <svg {...svgProps} width="15" height="15"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" /><circle cx="12" cy="12" r="3" /></svg>
);
const CloseIcon = () => (
    <svg {...svgProps} width="12" height="12" strokeWidth="2.4"><line x1="5" y1="5" x2="19" y2="19" /><line x1="19" y1="5" x2="5" y2="19" /></svg>
);
const PencilIcon = () => (
    <svg {...svgProps} width="15" height="15"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
);
const TrashIcon = () => (
    <svg {...svgProps} width="15" height="15"><path d="M3 6h18" /><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6M14 11v6" /></svg>
);

// events of the gear, the pop-up and the connection points must not reach the box (a double-click there would remove it)
const stop = (e) => e.stopPropagation();

function Box({ id, kind, data, selected, positionAbsoluteX, positionAbsoluteY }) {
    const { updateNodeData, deleteElements, getNode, getNodes } = useReactFlow();
    const [editing, setEditing] = useState(false);
    const [menuOpen, setMenuOpen] = useState(false);
    const locked = useStore((s) => !s.nodesDraggable);   // the lock button of the controls is on: no renaming, no removing
    const view = useStore((s) => s.transform.join(','));  // changes when the canvas is moved or zoomed
    const cancelled = useRef(false);   // Escape closes the field; the blur that follows must not save the half-typed name
    const gear = useRef(null);
    const box = useRef(null);
    const popup = useRef(null);
    const apps = useContext(ApplicationContext);
    const isGroup = kind === 'group';   // a Group has the + and eye buttons (applications) instead of the gear
    const anchor = () => gear.current || box.current;   // the pop-up sits under the gear, or under the Group box (right-click)
    const tenantEdit = useContext(TenantEditContext);
    // The first Network box of a drawing IS the tenant: its name is the tenant's name, so there is one name to edit, not two.
    const primary = useStore((st) => kind === 'network' && (st.nodes.find((n) => kindOf(n) === 'network') || {}).id === id);
    const shownName = primary && tenantEdit && tenantEdit.name ? tenantEdit.name : data.label;
    const drawingTenant = String(useContext(TenantContext) || data.tenantId || '').toLowerCase();   // the tenant of the drawing this box is on

    // the pop-up sits under the gear, its right edge on the gear's, kept inside the window
    useLayoutEffect(() => {
        if (!menuOpen || !anchor() || !popup.current) return;
        const r = anchor().getBoundingClientRect();
        const w = popup.current.offsetWidth || 208;
        const left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8));
        const top = Math.min(r.bottom + 6, Math.max(8, window.innerHeight - popup.current.offsetHeight - 8));
        popup.current.style.setProperty('--pop-top', `${Math.round(top)}px`);
        popup.current.style.setProperty('--pop-left', `${Math.round(left)}px`);
    }, [menuOpen]);

    // closes on Escape, on a click elsewhere, when the window changes, and when the box or the canvas moves (the pop-up would float away from it)
    const closeMenu = useCallback(() => setMenuOpen(false), []);
    useEffect(() => { closeMenu(); }, [view, positionAbsoluteX, positionAbsoluteY, locked, closeMenu]);
    useEffect(() => {
        if (!menuOpen) return undefined;
        const onKey = (e) => { if (e.key === 'Escape') { closeMenu(); gear.current?.focus(); } };
        const onDown = (e) => {
            if ((popup.current && popup.current.contains(e.target)) || (gear.current && gear.current.contains(e.target))) return;
            closeMenu();
        };
        document.addEventListener('keydown', onKey);
        document.addEventListener('mousedown', onDown, true);
        window.addEventListener('resize', closeMenu);
        return () => {
            document.removeEventListener('keydown', onKey);
            document.removeEventListener('mousedown', onDown, true);
            window.removeEventListener('resize', closeMenu);
        };
    }, [menuOpen, closeMenu]);
    useEffect(() => { if (menuOpen) popup.current?.querySelector('button')?.focus(); }, [menuOpen]);

    // a Group has no gear: right-click on it opens the same pop-up (Edit Name, Remove)
    const openMenuByClick = (e) => {
        e.preventDefault();
        if (!locked) setMenuOpen(true);
    };

    const commit = (value) => {
        const label = value.trim();
        if (label && !cancelled.current && label !== data.label) {
            if (labelTaken(getNodes(), id, kind, label)) {
                toast.warning(`There is already a ${KIND_LABEL[kind]} named "${label}". Choose another name.`);
            } else {
                // the new name and the Tenant ID are updated together; the drop-down of the panel and the autosave follow from the change
                updateNodeData(id, drawingTenant ? { label, tenantId: drawingTenant } : { label });
                toast.success(`${KIND_LABEL[kind]} renamed to "${label}".`);
            }
        }
        setEditing(false);
    };

    const startEdit = () => {
        if (locked) return;
        setMenuOpen(false);
        if (primary && tenantEdit) { tenantEdit.open(); return; }   // the tenant's name is edited in one place (the Edit Tenant pop-up)
        cancelled.current = false;
        setEditing(true);
    };

    // removes the box and the arrows on it; a plain toast says it is done (no Undo).
    // A Network box (the tenant's box) is only removed after the confirm pop-up (Confirm / Cancel); the page's onBeforeDelete asks it,
    // so the gear, a double-click and the Delete key all go through the same question. Cancel leaves everything as it is.
    const remove = async () => {
        if (locked) return;
        if (!getNode(id)) return;
        setMenuOpen(false);
        const done = await deleteElements({ nodes: [{ id }] });
        if (!done || !done.deletedNodes || !done.deletedNodes.length) return;   // cancelled
        toast.success(`${data.label} was removed.`);
    };

    return (
        <div
            className={`${BOX} ${BOX_SIZE[kind]} ${TONE[kind]} ${selected ? BOX_SELECTED : BOX_IDLE}`}
            ref={box}
            title={locked ? undefined : kind === 'group' ? 'Double-click to remove. Right-click for Edit Name and Remove.' : 'Double-click to remove'}
            onDoubleClick={remove}
            onContextMenu={kind === 'group' ? openMenuByClick : undefined}
        >
            {/* top connection point: a Group and a Node receive arrows here */}
            {kind !== 'network' && <Handle id="in" type="target" position={Position.Top} className={HANDLE} onDoubleClick={stop} />}

            <span className={ICON}>{KIND_ICON[kind]}</span>

            <div className="flex flex-col gap-px min-w-0">
                <span className={KIND}>{KIND_LABEL[kind]}</span>
                {editing && !locked ? (
                    <input
                        className={INPUT}
                        autoFocus
                        maxLength={100}
                        defaultValue={data.label}
                        aria-label={`Name of this ${KIND_LABEL[kind]}`}
                        onFocus={(e) => e.target.select()}
                        onDoubleClick={stop}
                        onBlur={(e) => commit(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') e.currentTarget.blur();
                            if (e.key === 'Escape') { cancelled.current = true; e.currentTarget.blur(); }
                        }}
                    />
                ) : (
                    <span className={LABEL} title={shownName}>{shownName}</span>
                )}
            </div>

            {isGroup && apps ? (
                // a Group: + adds an application, the eye lists the applications (both work on a locked canvas too)
                <div className={APP_BTNS} onDoubleClick={stop}>
                    <button type="button" className={APP_BTN} aria-label={`Add an application from ${data.label}`} title="Add application" onClick={() => apps.create(id)}><PlusIcon /></button>
                    <button type="button" className={APP_BTN} aria-label={`View the applications from ${data.label}`} title="View applications" onClick={() => apps.list(id)}><EyeIcon /></button>
                </div>
            ) : !locked && (
                <button
                    ref={gear}
                    type="button"
                    className={GEAR}
                    aria-label={`Settings of ${data.label}`}
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    title="Settings"
                    onClick={() => setMenuOpen((o) => !o)}
                    onDoubleClick={stop}
                >
                    <GearIcon />
                </button>
            )}

            {menuOpen && !locked && createPortal(
                <div
                    ref={popup}
                    role="menu"
                    aria-label={`Settings of ${data.label}`}
                    className={`${POPUP} ${TONE[kind]}`}
                    onDoubleClick={stop}
                >
                    <div className="flex items-start justify-between gap-2 py-1.5 px-2.5 mb-1 border-b border-b-[color:var(--c-border)]">
                        <div className="min-w-0">
                            <div className={KIND}>{KIND_LABEL[kind]}</div>
                            <div className="text-[13px] font-semibold text-[color:var(--c-text)] whitespace-nowrap overflow-hidden text-ellipsis">{shownName}</div>
                        </div>
                        <button type="button" className={POP_CLOSE} onClick={() => { closeMenu(); gear.current?.focus(); }} title="Close" aria-label="Close">
                            <CloseIcon />
                        </button>
                    </div>
                    <button type="button" role="menuitem" className={POP_ITEM} onClick={startEdit}><PencilIcon />Edit Name</button>
                    <button type="button" role="menuitem" className={POP_DANGER} onClick={remove}><TrashIcon />Remove</button>
                    {drawingTenant && (
                        <div className="mt-1 pt-1.5 px-2.5 pb-1 border-t border-t-[color:var(--c-border)]">
                            <div className={KIND}>Tenant ID</div>
                            <div className="font-mono text-[11px] text-[color:var(--c-text-2)] break-all" title={drawingTenant}>{drawingTenant}</div>
                        </div>
                    )}
                </div>,
                document.body,
            )}

            {/* bottom connection point: a Network and a Group send arrows from here */}
            {kind !== 'node' && <Handle id="out" type="source" position={Position.Bottom} className={HANDLE} onDoubleClick={stop} />}
        </div>
    );
}

export const NetworkBox = (props) => <Box {...props} kind="network" />;
export const GroupBox = (props) => <Box {...props} kind="group" />;
export const DeviceBox = (props) => <Box {...props} kind="node" />;
