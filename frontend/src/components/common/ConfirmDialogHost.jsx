import { useEffect, useRef, useState } from 'react';
import { CONFIRM_BACKDROP, MODAL_CARD, MODAL_BTN, MODAL_BTN_CANCEL, MODAL_BTN_VARIANT } from './modalClasses';

// Shows the pop-ups asked for with confirmDialog() (utils/confirm.js), one at a time.
const ICON_COLORS = {
    danger: { bg: 'color-mix(in srgb, var(--c-danger) 14%, var(--c-surface))', fg: 'var(--c-danger)' },
    primary: { bg: 'var(--c-tint)', fg: 'var(--c-accent)' }
};

export default function ConfirmDialogHost() {
    const [queue, setQueue] = useState([]);
    const cancelRef = useRef(null);
    const current = queue[0] || null;

    useEffect(() => {
        const onConfirm = (e) => setQueue(q => [...q, e.detail]);
        window.addEventListener('app-confirm', onConfirm);
        return () => window.removeEventListener('app-confirm', onConfirm);
    }, []);

    const close = (answer) => {
        if (!current) return;
        current.resolve(answer);
        setQueue(q => q.slice(1));
    };

    // Esc = cancel. Focus starts on Cancel so an accidental Enter cannot delete anything.
    useEffect(() => {
        if (!current) return;
        const onKey = (e) => { if (e.key === 'Escape') close(false); };
        window.addEventListener('keydown', onKey);
        if (cancelRef.current) cancelRef.current.focus();
        return () => window.removeEventListener('keydown', onKey);
    }, [current]);

    if (!current) return null;

    const variant = current.variant === 'primary' ? 'primary' : 'danger';
    const colors = ICON_COLORS[variant];

    return (
        <div className={CONFIRM_BACKDROP} onClick={() => close(false)}>
            <div
                className={`${MODAL_CARD} w-full max-w-[420px] max-h-[calc(100dvh_-_24px)] overflow-y-auto pt-7 px-7 pb-6 max-[480px]:pt-5 max-[480px]:px-4 max-[480px]:pb-4 text-center`}
                role="alertdialog"
                aria-modal="true"
                aria-label={current.title || 'Please confirm'}
                onClick={(e) => e.stopPropagation()}

            >
                <div className="w-15 h-15 rounded-[50%] mt-0 mx-auto mb-4 flex items-center justify-center" style={{ backgroundColor: colors.bg, color: colors.fg }}>
                    {variant === 'danger' ? (
                        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M3 6h18" />
                            <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
                            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                            <path d="M10 11v6" />
                            <path d="M14 11v6" />
                        </svg>
                    ) : (
                        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <circle cx="12" cy="12" r="10" />
                            <path d="M12 16v-4" />
                            <path d="M12 8h.01" />
                        </svg>
                    )}
                </div>
                <h3 className="mt-0 mx-0 mb-2 text-[20px] text-[color:var(--c-text)]">{current.title || 'Are you sure?'}</h3>
                {current.message && (
                    <p className="m-0 text-[14px] leading-[1.55] text-[color:var(--c-muted)] whitespace-pre-line">{current.message}</p>
                )}
                <div className="flex justify-center gap-3 mt-6 max-[380px]:flex-col-reverse [&>button]:max-[380px]:w-full">
                    <button ref={cancelRef} className={`${MODAL_BTN} ${MODAL_BTN_CANCEL}`} onClick={() => close(false)}>
                        {current.cancelText || 'Cancel'}
                    </button>
                    <button className={`${MODAL_BTN} ${MODAL_BTN_VARIANT[variant]}`} onClick={() => close(true)}>
                        {current.confirmText || (variant === 'danger' ? 'Delete' : 'OK')}
                    </button>
                </div>
            </div>
        </div>
    );
}
