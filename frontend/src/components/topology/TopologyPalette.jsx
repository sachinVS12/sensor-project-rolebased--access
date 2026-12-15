import { useEffect, useRef, useState } from 'react';
import { KINDS, KIND_LABEL } from '../../utils/topology';
import { TONE } from './TopologyBoxes';
import TopologyNameMenu from './TopologyNameMenu';

// The panel of the Topology page where a box is picked: drag it onto the canvas, or click it (touch screens cannot drag).
// On desktop it sits on the right and the round button folds it to a rail; on phones it lies below the canvas.
// Resting the pointer on a kind (or clicking its arrow, the only way on a touch screen) folds out a drop-down with the names
// of the boxes of that kind on the canvas (TopologyNameMenu); choosing a name selects that box and brings it into view.

export const DRAG_TYPE = 'application/topology-box';

const HINTS = {
    network: 'Top of the tree. Connects down to Groups.',
    group: 'Needs one Network above it. Holds many Nodes.',
    node: 'Belongs to exactly one Group.',
};

const ASIDE = 'flex flex-col gap-5 shrink-0 min-h-0 min-w-0 overflow-y-auto bg-[color:var(--c-surface)] border-l border-l-[color:var(--c-border)] py-5 [transition:width_0.25s_ease] max-[768px]:w-full max-[768px]:border-l-0 max-[768px]:border-t max-[768px]:border-t-[color:var(--c-border)] max-[768px]:p-3 max-[768px]:gap-2.5';
const TOGGLE = 'grid place-items-center w-9 h-9 p-0 text-[color:var(--c-text)] bg-[color:var(--c-bg)] border border-[color:var(--c-border)] rounded-[10px] cursor-pointer hover:bg-[color:var(--c-surface-2)] focus-visible:[outline:2px_solid_var(--c-accent)] focus-visible:[outline-offset:2px] max-[768px]:hidden';
const CHIP = 'flex items-center gap-3 p-3.5 bg-[color:var(--c-surface)] border border-[color:var(--c-border)] rounded-[16px] cursor-grab select-none [transition:background-color_0.18s,_border-color_0.18s,_box-shadow_0.18s,_transform_0.18s] hover:bg-[color:color-mix(in_srgb,var(--k)_16%,var(--c-surface))] hover:border-[color:var(--k)] hover:-translate-y-px hover:[box-shadow:0_6px_18px_-8px_rgba(40,50,90,0.3)] active:cursor-grabbing focus-visible:[outline:2px_solid_var(--k)] focus-visible:[outline-offset:2px] max-[768px]:min-w-52 max-[768px]:p-2.5';
const ARROW = 'absolute top-1/2 right-2 -translate-y-1/2 grid place-items-center w-7 h-7 p-0 text-[color:var(--c-text-2)] bg-transparent border-none rounded-[8px] cursor-pointer [transition:background-color_0.15s,_color_0.15s] hover:bg-[color:color-mix(in_srgb,var(--k)_20%,var(--c-surface))] hover:text-[color:var(--c-text)] focus-visible:[outline:2px_solid_var(--k)] [&_svg]:[transition:transform_0.18s]';
const COUNT = 'shrink-0 min-w-5 py-px px-1.5 rounded-full text-center text-[10.5px] font-bold text-[color:var(--c-text-2)] bg-[color:color-mix(in_srgb,var(--k)_20%,var(--c-surface))]';
const OPEN_DELAY_MS = 120;    // a pointer only passing over a kind does not flash its menu
const CLOSE_DELAY_MS = 220;   // time to move from the kind to its menu without it folding up
const SWATCH = 'w-8.5 h-8.5 shrink-0 border border-[color:var(--k)] bg-[color:color-mix(in_srgb,var(--k)_28%,var(--c-surface))]';

export default function TopologyPalette({ collapsed, onToggle, onAdd, names, onPick }) {
    // folded only from 768 px up; a phone always shows the full row
    const hideWhenFolded = collapsed ? 'min-[768px]:hidden' : '';

    const [openKind, setOpenKind] = useState('');   // the kind whose drop-down is out ('' = none)
    const [pinned, setPinned] = useState(false);    // opened by its arrow: stays out until the arrow, Escape or a click elsewhere
    const anchors = useRef({});                     // kind -> the element the drop-down is placed against
    const timer = useRef(null);
    const list = (kind) => (names && names[kind]) || [];

    const cancel = () => { clearTimeout(timer.current); timer.current = null; };
    const hoverOpen = (kind) => {
        cancel();
        if (pinned && openKind === kind) return;
        timer.current = setTimeout(() => { setPinned(false); setOpenKind(kind); }, openKind ? 0 : OPEN_DELAY_MS);
    };
    const hoverClose = () => {
        cancel();
        if (pinned) return;
        timer.current = setTimeout(() => setOpenKind(''), CLOSE_DELAY_MS);
    };
    const close = () => { cancel(); setPinned(false); setOpenKind(''); };
    const toggle = (kind) => {
        cancel();
        if (openKind === kind && pinned) { close(); return; }
        setOpenKind(kind);
        setPinned(true);
    };
    useEffect(() => cancel, []);

    // Escape folds it up; while pinned, a click outside the kind and its drop-down does too
    useEffect(() => {
        if (!openKind) return undefined;
        const onKey = (e) => { if (e.key === 'Escape') close(); };
        const onDown = (e) => {
            if (!pinned) return;
            const menu = document.getElementById(`topology-menu-${openKind}`);
            const anchor = anchors.current[openKind];
            if ((menu && menu.contains(e.target)) || (anchor && anchor.contains(e.target))) return;
            close();
        };
        document.addEventListener('keydown', onKey);
        document.addEventListener('mousedown', onDown);
        return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown); };
    }, [openKind, pinned]);   // eslint-disable-line react-hooks/exhaustive-deps

    const pick = (id) => { close(); onPick(id); };

    const onDragStart = (e, kind) => {
        close();
        e.dataTransfer.setData(DRAG_TYPE, kind);
        e.dataTransfer.effectAllowed = 'move';
    };

    return (
        <aside className={`${ASIDE} ${collapsed ? 'min-[768px]:w-19 min-[768px]:px-3.5 min-[768px]:items-center' : 'min-[768px]:w-74 min-[768px]:px-5'}`} aria-label="Boxes">
            <header className="flex flex-col gap-1.5 max-[768px]:hidden">
                <button
                    type="button"
                    className={TOGGLE}
                    onClick={onToggle}
                    aria-expanded={!collapsed}
                    aria-label={collapsed ? 'Expand the box panel' : 'Collapse the box panel'}
                    title={collapsed ? 'Expand the box panel' : 'Collapse the box panel'}
                >
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d={collapsed ? 'm15 6-6 6 6 6' : 'm9 6 6 6-6 6'} />
                    </svg>
                </button>
                <h3 className={`mt-3 text-[18px] font-bold text-[color:var(--c-text)] ${hideWhenFolded}`}>Boxes</h3>
                <p className={`text-[13px] leading-normal text-[color:var(--c-text-2)] ${hideWhenFolded}`}>Drag a box onto the canvas (or click it), then pull from its dot to link it.</p>
            </header>

            <div className="flex flex-col gap-2.5 max-[768px]:flex-row max-[768px]:overflow-x-auto max-[768px]:[scrollbar-width:thin]">
                {KINDS.map((kind) => (
                    <div
                        key={kind}
                        ref={(el) => { anchors.current[kind] = el; }}
                        className={`relative ${TONE[kind]} max-[768px]:shrink-0`}
                        onMouseEnter={() => hoverOpen(kind)}
                        onMouseLeave={hoverClose}
                    >
                    <div
                        role="button"
                        tabIndex={0}
                        draggable
                        className={`${CHIP} ${collapsed ? 'min-[768px]:p-1.5' : 'pr-11'}`}
                        title={`Add a ${KIND_LABEL[kind]}: drag it onto the canvas or click it`}
                        aria-label={`Add a ${KIND_LABEL[kind]}`}
                        onDragStart={(e) => onDragStart(e, kind)}
                        onClick={() => onAdd(kind)}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onAdd(kind); } }}
                    >
                        <span className={`${SWATCH} ${kind === 'network' ? 'rounded-full' : 'rounded-[10px]'}`} />
                        <span className={`flex flex-col gap-0.5 min-w-0 flex-1 ${hideWhenFolded}`}>
                            <span className="flex items-center gap-2">
                                <strong className="text-[13.5px] font-semibold text-[color:var(--c-text)]">{KIND_LABEL[kind]}</strong>
                                <span className={COUNT} title={`${list(kind).length} on the canvas`}>{list(kind).length}</span>
                            </span>
                            <small className="text-[11.5px] leading-snug text-[color:var(--c-muted)]">{HINTS[kind]}</small>
                        </span>
                    </div>
                    <button
                        type="button"
                        className={`${ARROW} ${hideWhenFolded}`}
                        aria-haspopup="menu"
                        aria-expanded={openKind === kind}
                        aria-controls={`topology-menu-${kind}`}
                        aria-label={`${openKind === kind ? 'Hide' : 'Show'} the ${KIND_LABEL[kind]} names`}
                        title={`${KIND_LABEL[kind]} names`}
                        onClick={() => toggle(kind)}
                    >
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={openKind === kind ? 'rotate-180' : ''}>
                            <path d="m6 9 6 6 6-6" />
                        </svg>
                    </button>
                    <TopologyNameMenu
                        id={`topology-menu-${kind}`}
                        kind={kind}
                        open={openKind === kind}
                        anchor={anchors.current[kind]}
                        items={list(kind)}
                        onPick={pick}
                        onEnter={cancel}
                        onLeave={hoverClose}
                    />
                    </div>
                ))}
            </div>

            <footer className={`mt-auto flex flex-col gap-1.5 text-[12px] leading-snug text-[color:var(--c-muted)] max-[768px]:hidden ${hideWhenFolded}`}>
                <span>Click the Settings icon on a box to edit its name or remove it.</span>
                <span>Double-click a box to remove it (Undo is offered).</span>
                <span>Select a box or arrow and press Delete to remove it.</span>
            </footer>
        </aside>
    );
}
