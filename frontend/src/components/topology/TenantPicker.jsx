import { useEffect, useId, useRef, useState } from 'react';

// The tenant dropdown of the Topology page. A native <select> cuts "name (tenant ID)" off at the width of the box and ignores the theme
// in its open list, so this one shows every tenant as lines: the name, the company that owns it (Companies page, when there is one), and under it the whole tenant ID.
// Keyboard: Enter / Space / arrow keys open it, arrows + Home / End move, Enter / Space choose, Escape or Tab close it.

const TRIGGER = 'flex items-center gap-2.5 w-full h-9 py-0 px-2.5 m-0 box-border text-left font-[inherit] text-[14px] text-[color:var(--c-text)] bg-[color:var(--c-surface)] border border-[color:var(--c-border-strong)] rounded-[6px] cursor-pointer outline-none hover:bg-[color:var(--c-surface-2)] focus-visible:[outline:2px_solid_var(--c-accent)] focus-visible:[outline-offset:1px] disabled:opacity-60 disabled:cursor-default disabled:hover:bg-[color:var(--c-surface)]';
const LIST = 'absolute left-0 top-full z-20 mt-1 w-full min-w-[min(22rem,calc(100vw-2rem))] max-h-72 overflow-y-auto py-1 m-0 list-none bg-[color:var(--c-surface)] border border-[color:var(--c-border-strong)] rounded-[8px] [box-shadow:0_12px_28px_-10px_rgba(0,0,0,0.45)] outline-none';

const Check = () => (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m5 12 5 5 9-10" />
    </svg>
);

export default function TenantPicker({ tenants, value, onChange, disabled, placeholder, labelledBy }) {
    const uid = useId();
    const root = useRef(null);
    const list = useRef(null);
    const trigger = useRef(null);
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(0);

    const index = tenants.findIndex((t) => t.id === value);
    const current = tenants[index];

    useEffect(() => {
        if (!open) return undefined;
        const outside = (e) => { if (root.current && !root.current.contains(e.target)) setOpen(false); };
        document.addEventListener('mousedown', outside);
        return () => document.removeEventListener('mousedown', outside);
    }, [open]);

    useEffect(() => {
        if (!open) return;
        if (list.current) list.current.focus();
        const row = document.getElementById(`${uid}-${active}`);
        if (row && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
    }, [open, active, uid]);

    const show = () => { setActive(Math.max(index, 0)); setOpen(true); };
    const close = () => { setOpen(false); if (trigger.current) trigger.current.focus(); };
    const pick = (id) => { close(); if (id !== value) onChange(id); };

    const onTriggerKey = (e) => {
        if (['ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); show(); }
    };
    const onListKey = (e) => {
        const last = tenants.length - 1;
        if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, last)); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
        else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
        else if (e.key === 'End') { e.preventDefault(); setActive(last); }
        else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (tenants[active]) pick(tenants[active].id); }
        else if (e.key === 'Escape') { e.preventDefault(); close(); }
        else if (e.key === 'Tab') setOpen(false);
    };

    return (
        <div className="relative flex-1 min-w-0" ref={root}>
            <button
                ref={trigger}
                id="topology-tenant"
                type="button"
                className={TRIGGER}
                disabled={disabled}
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-labelledby={labelledBy ? `${labelledBy} topology-tenant` : undefined}
                title={current ? `${current.name || 'Tenant'}${current.company ? ` (${current.company})` : ''} ${current.id}` : undefined}
                onClick={() => (open ? close() : show())}
                onKeyDown={onTriggerKey}
            >
                {current ? (
                    <span className="flex items-baseline gap-2.5 min-w-0 flex-1">
                        {current.name && <strong className="shrink-0 max-w-[35%] truncate font-semibold">{current.name}</strong>}
                        {current.company && <span className="shrink-0 max-w-[30%] truncate py-px px-1.5 rounded-[999px] bg-[color:var(--c-surface-2)] border border-[color:var(--c-border)] text-[11px] font-semibold text-[color:var(--c-text-2)]">{current.company}</span>}
                        <span className="min-w-0 truncate font-mono text-[12px] text-[color:var(--c-muted)]">{current.id}</span>
                    </span>
                ) : (
                    <span className="flex-1 text-[color:var(--c-muted)]">{placeholder}</span>
                )}
                <svg className="shrink-0 text-[color:var(--c-text-2)]" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d={open ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'} />
                </svg>
            </button>

            {open && (
                <ul
                    ref={list}
                    role="listbox"
                    tabIndex={-1}
                    className={LIST}
                    aria-labelledby={labelledBy}
                    aria-activedescendant={`${uid}-${active}`}
                    onKeyDown={onListKey}
                >
                    {tenants.map((t, i) => (
                        <li
                            key={t.id}
                            id={`${uid}-${i}`}
                            role="option"
                            aria-selected={t.id === value}
                            className={`flex items-center gap-2.5 py-2 px-3 cursor-pointer ${i === active ? 'bg-[color:var(--c-surface-2)]' : ''}`}
                            onMouseEnter={() => setActive(i)}
                            onClick={() => pick(t.id)}
                        >
                            <span className="flex flex-col gap-0.5 min-w-0 flex-1">
                                <strong className="text-[14px] font-semibold text-[color:var(--c-text)] break-words">{t.name || 'Unnamed tenant'}</strong>
                                {t.company && <span className="text-[12px] font-semibold text-[color:var(--c-text-2)] break-words">Company: {t.company}</span>}
                                <span className="font-mono text-[12px] text-[color:var(--c-muted)] break-all">{t.id}</span>
                            </span>
                            <span className={`shrink-0 text-[color:var(--c-accent)] ${t.id === value ? '' : 'invisible'}`}><Check /></span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
