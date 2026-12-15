import { useEffect } from 'react';
import { MODAL_BACKDROP, MODAL_CARD, MODAL_CLOSE } from './modalClasses';

// Pop-up window: blurred backdrop, rounded card, title bar with a round close button.
// Esc or a click on the backdrop closes it. Used for the Task page "Downlink data" popup.
export default function Modal({ title, subtitle, onClose, children, maxWidth = '640px' }) {
    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    return (
        <div className={MODAL_BACKDROP} onClick={onClose}>
            <div
                className={`${MODAL_CARD} w-full max-h-[calc(100dvh_-_24px)] min-[768px]:max-h-[85dvh] flex flex-col`}
                role="dialog"
                aria-modal="true"
                aria-label={title}
                onClick={(e) => e.stopPropagation()}
                style={{ maxWidth: maxWidth }}
            >
                <div className="flex justify-between items-center gap-3 py-4.5 px-5.5 max-[480px]:py-3.5 max-[480px]:px-4 border-b border-b-[color:var(--c-border)] [background:linear-gradient(180deg,_var(--c-surface-2)_0%,_var(--c-surface)_100%)]">
                    <div className="min-w-0">
                        <h3 className="m-0 text-[18px] [overflow-wrap:anywhere] text-[color:var(--c-text)]">{title}</h3>
                        {subtitle && <div className="mt-[3px] text-[13px] text-[color:var(--c-muted)]">{subtitle}</div>}
                    </div>
                    <button className={`${MODAL_CLOSE} shrink-0`} onClick={onClose} title="Close" aria-label="Close">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                            <line x1="5" y1="5" x2="19" y2="19" />
                            <line x1="19" y1="5" x2="5" y2="19" />
                        </svg>
                    </button>
                </div>
                <div className="pt-5 px-5.5 pb-5.5 max-[480px]:pt-4 max-[480px]:px-4 max-[480px]:pb-4 overflow-y-auto min-w-0 [overscroll-behavior:contain]">{children}</div>
            </div>
        </div>
    );
}
