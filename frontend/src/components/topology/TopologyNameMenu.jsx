import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { KIND_LABEL } from '../../utils/topology';
import { TONE, KIND_ICON } from './TopologyBoxes';

// The drop-down of one box kind of the Topology panel (Network, Group or Node): the names of the boxes of that kind on the canvas.
// It opens when the pointer rests on the kind in the panel (or its arrow is clicked) and folds up again when the pointer leaves.
// It is drawn in <body> with a fixed position, because the panel scrolls and would cut it off; the theme colours live on <html>, so it follows the theme.
// Styled only with Tailwind classes: the place on screen is known only while the page runs, so the code sets five CSS variables
// (--menu-top, --menu-right, --menu-left, --menu-bottom, --menu-max) on the element and the classes top-[var(--menu-top)] ... read them (no inline style attribute).
//   desktop: to the left of the kind, over the canvas, so it never covers the other kinds of the panel
//   phone:   above the kind (the panel is a row under the canvas)

const WIDTH = 256;
const MENU = 'fixed z-[60] w-64 max-h-[var(--menu-max)] top-[var(--menu-top)] right-[var(--menu-right)] max-[768px]:top-auto max-[768px]:right-auto max-[768px]:left-[var(--menu-left)] max-[768px]:bottom-[var(--menu-bottom)] flex flex-col bg-[color:var(--c-surface)] border border-[color:var(--c-border)] rounded-[14px] [box-shadow:0_18px_40px_-14px_rgba(20,30,60,0.45)] overflow-hidden origin-top-right [transition:opacity_0.16s_ease,_transform_0.16s_ease,_visibility_0.16s] max-[768px]:origin-bottom-left';
const SHOWN = 'opacity-100 visible scale-100';
const HIDDEN = 'opacity-0 invisible scale-95 pointer-events-none';
const ROW = 'flex items-center gap-2.5 w-full py-2 px-3 text-left font-[inherit] bg-transparent border-none rounded-[10px] cursor-pointer [transition:background-color_0.12s] hover:bg-[color:color-mix(in_srgb,var(--k)_14%,var(--c-surface))] focus-visible:bg-[color:color-mix(in_srgb,var(--k)_14%,var(--c-surface))] focus-visible:outline-none';

// the place of the drop-down in px: desktop uses top + right (left of the kind), a phone left + bottom (above the kind)
function place(anchor) {
    const r = anchor.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (vw < 768) {
        return { left: Math.max(8, Math.min(r.left, vw - WIDTH - 8)), bottom: vh - r.top + 8, max: Math.max(140, r.top - 16), top: 0, right: 0 };
    }
    const top = Math.max(8, Math.min(r.top, vh - 160));
    return { top, right: vw - r.left + 10, max: vh - top - 12, left: 0, bottom: 0 };
}

export default function TopologyNameMenu({ id, kind, open, anchor, items, onPick, onEnter, onLeave }) {
    const [shown, setShown] = useState(false);   // mounted once it has been opened (it stays mounted so it can fold up smoothly)
    const box = useRef(null);

    // placed when it opens, and again while open when the window scrolls or is resized: the numbers go into the CSS variables the classes read
    useLayoutEffect(() => {
        if (!open || !anchor) return undefined;
        setShown(true);
        const update = () => {
            const el = box.current;
            if (!el) return;
            const p = place(anchor);
            for (const k of ['top', 'right', 'left', 'bottom', 'max']) el.style.setProperty(`--menu-${k}`, `${Math.round(p[k])}px`);
        };
        update();
        window.addEventListener('resize', update);
        window.addEventListener('scroll', update, true);
        return () => { window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true); };
    }, [open, anchor, shown]);

    if (!shown) return null;
    const label = KIND_LABEL[kind];

    return createPortal(
        <div
            ref={box}
            id={id}
            role="menu"
            aria-label={`${label} names`}
            aria-hidden={!open}
            className={`${MENU} ${TONE[kind]} ${open ? SHOWN : HIDDEN}`}
            onMouseEnter={onEnter}
            onMouseLeave={onLeave}
        >
            <div className="flex items-center justify-between gap-2 py-2.5 px-3.5 border-b border-b-[color:var(--c-border)] bg-[color:color-mix(in_srgb,var(--k)_10%,var(--c-surface))]">
                <strong className="text-[13px] font-semibold text-[color:var(--c-text)]">{label}s on the canvas</strong>
                <span className="py-0.5 px-2 rounded-full text-[11px] font-bold text-white bg-[color:var(--k)]">{items.length}</span>
            </div>
            {items.length ? (
                <ul className="flex flex-col gap-0.5 m-0 p-1.5 list-none overflow-y-auto min-h-0 [scrollbar-width:thin]">
                    {items.map((it) => (
                        <li key={it.id}>
                            <button type="button" role="menuitem" tabIndex={open ? 0 : -1} className={ROW} title={`Show ${it.label} on the canvas`} onClick={() => onPick(it.id)}>
                                <span className={`grid place-items-center shrink-0 w-7 h-7 rounded-[9px] text-white bg-[color:var(--k)] [&_svg]:w-4 [&_svg]:h-4`}>{KIND_ICON[kind]}</span>
                                <span className="flex flex-col min-w-0">
                                    <span className="text-[13px] font-semibold text-[color:var(--c-text)] whitespace-nowrap overflow-hidden text-ellipsis">{it.label}</span>
                                    {kind !== 'network' && (
                                        <span className="text-[11px] text-[color:var(--c-muted)] whitespace-nowrap overflow-hidden text-ellipsis">
                                            {it.parent ? `in ${it.parent}` : `Not linked to a ${kind === 'group' ? 'Network' : 'Group'}`}
                                        </span>
                                    )}
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>
            ) : (
                <p className="m-0 py-4 px-3.5 text-[12.5px] leading-snug text-[color:var(--c-muted)]">No {label}s yet. Drag one onto the canvas or click the {label} box in the panel.</p>
            )}
        </div>,
        document.body,
    );
}
