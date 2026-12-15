import { useEffect, useRef, useState } from 'react';

// Shows the toast notifications sent with toast.success / error / warning / info (utils/toast.js).
// White card, coloured icon on the left, grey x on the right and a coloured bar at the bottom
// that runs out when the toast closes. Top-right, below the navbar.

const COLORS = {
    success: '#2db742',
    error: '#e74c3c',
    warning: '#f5b400',
    info: '#2196f3'
};

const MAX_VISIBLE = 5;

function ToastIcon({ type }) {
    const color = COLORS[type] || COLORS.info;
    if (type === 'warning') {
        return (
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 2.6c.5 0 1 .3 1.3.8l9 15.6c.6 1-.1 2.3-1.3 2.3H3c-1.2 0-1.9-1.3-1.3-2.3l9-15.6c.3-.5.8-.8 1.3-.8z" fill={color} />
                <rect x="11" y="8.5" width="2" height="6.5" rx="1" fill="#fff" />
                <circle cx="12" cy="17.8" r="1.2" fill="#fff" />
            </svg>
        );
    }
    return (
        <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="11" fill={color} />
            {type === 'success' && <path d="M7 12.5l3.3 3.3L17 9" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />}
            {type === 'error' && (
                <>
                    <rect x="11" y="6" width="2" height="7" rx="1" fill="#fff" />
                    <circle cx="12" cy="16.6" r="1.3" fill="#fff" />
                </>
            )}
            {type !== 'success' && type !== 'error' && (
                <>
                    <circle cx="12" cy="7.4" r="1.3" fill="#fff" />
                    <rect x="11" y="10" width="2" height="7.5" rx="1" fill="#fff" />
                </>
            )}
        </svg>
    );
}

export default function ToastContainer() {
    const [items, setItems] = useState([]);
    const timers = useRef({});

    const remove = (id) => {
        clearTimeout(timers.current[id]);
        delete timers.current[id];
        setItems(list => list.filter(t => t.id !== id));
    };

    useEffect(() => {
        const onToast = (e) => {
            const ms = e.detail.duration ?? (e.detail.type === 'error' ? 7000 : 4500);
            const t = { ...e.detail, ms };
            setItems(list => [...list, t].slice(-MAX_VISIBLE));
            timers.current[t.id] = setTimeout(() => remove(t.id), ms);
        };
        window.addEventListener('app-toast', onToast);
        return () => {
            window.removeEventListener('app-toast', onToast);
            Object.values(timers.current).forEach(clearTimeout);
        };
    }, []);

    if (items.length === 0) return null;

    return (
        <div className="fixed top-18 right-5 z-[2100] flex flex-col gap-3 w-[360px] max-w-[calc(100vw_-_40px)] max-[480px]:right-3 max-[480px]:left-3 max-[480px]:w-auto max-[480px]:max-w-none">
            {items.map(t => {
                const color = COLORS[t.type] || COLORS.info;
                return (
                    <div key={t.id} role={t.type === 'error' ? 'alert' : 'status'} className="group animate-toast-in relative flex items-center gap-3.5 pt-4.5 pr-10 pb-5 pl-4 bg-[color:var(--c-surface)] text-[color:var(--c-text)] rounded-[6px] [box-shadow:0_4px_14px_rgba(15,_23,_42,_0.22)] text-[15px] max-[480px]:text-[14px] leading-[1.4] overflow-hidden">
                        <span className="shrink-0 flex"><ToastIcon type={t.type} /></span>
                        <div className="flex-1 whitespace-pre-line [word-break:break-word]">
                            {t.message}
                            {t.action && (
                                <button
                                    onClick={() => { t.action.onClick && t.action.onClick(); remove(t.id); }}
                                    className="block mt-1.5 p-0 [background:none] border-none cursor-pointer underline text-[13px] font-semibold" style={{ color: color }}
                                >{t.action.label}</button>
                            )}
                        </div>
                        <button
                            onClick={() => remove(t.id)}
                            aria-label="Close"
                            className="absolute top-1.5 right-2.5 [background:none] border-none text-[color:var(--c-muted)] cursor-pointer text-[20px] leading-[1] py-0.5 px-1"
                        >×</button>
                        <div className="absolute left-0 bottom-0 h-1 w-full animate-toast-progress group-hover:[animation-play-state:paused]" style={{ backgroundColor: color, animationDuration: `${t.ms}ms` }} />
                    </div>
                );
            })}
        </div>
    );
}
