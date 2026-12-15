// Tailwind classes of the pop-up windows (Modal.jsx and the confirm dialog).

export const MODAL_BACKDROP = 'fixed inset-0 z-[1800] flex items-center justify-center p-5 bg-[color:rgba(15,_23,_42,_0.5)] [backdrop-filter:blur(3px)] [-webkit-backdrop-filter:blur(3px)] animate-modal-fade max-[768px]:p-3 max-[480px]:p-2';
// the confirm question is always above the pop-up it was asked from (a list pop-up is drawn later in the page than the confirm host)
export const CONFIRM_BACKDROP = MODAL_BACKDROP.replace('z-[1800]', 'z-[1900]');
export const MODAL_CARD = 'bg-[color:var(--c-surface)] rounded-[16px] [box-shadow:0_24px_60px_rgba(15,_23,_42,_0.35)] animate-modal-pop overflow-hidden';
export const MODAL_BTN = 'py-2.5 px-5.5 rounded-[10px] text-[14px] font-semibold font-[inherit] cursor-pointer [transition:background-color_0.15s,_box-shadow_0.15s,_transform_0.05s] active:[transform:translateY(1px)] focus-visible:[outline:3px_solid_rgba(52,_152,_219,_0.45)] focus-visible:[outline-offset:2px]';
export const MODAL_BTN_CANCEL = 'bg-[color:var(--c-surface)] text-[color:var(--c-text-2)] border border-[color:var(--c-border-strong)] hover:bg-[color:var(--c-surface-2)]';
export const MODAL_BTN_DANGER = 'bg-[#e74c3c] text-white border border-[#e74c3c] [box-shadow:0_6px_14px_rgba(231,_76,_60,_0.3)] hover:bg-[#d63c2c]';
export const MODAL_BTN_PRIMARY = 'bg-[color:var(--c-accent)] text-[color:var(--c-on-accent)] border border-[color:var(--c-accent)] [box-shadow:0_6px_14px_rgba(30,_58,_138,_0.28)] hover:bg-[color:var(--c-accent-hover)]';
export const MODAL_CLOSE = 'bg-[color:var(--c-surface-2)] border-none w-8 h-8 rounded-[50%] flex items-center justify-center cursor-pointer text-[color:var(--c-text-2)] [transition:background-color_0.15s] hover:bg-[color:var(--c-border)]';
export const MODAL_BTN_VARIANT = { cancel: MODAL_BTN_CANCEL, danger: MODAL_BTN_DANGER, primary: MODAL_BTN_PRIMARY };
