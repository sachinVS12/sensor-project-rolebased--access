// Tailwind classes of the login / forgot password / reset password screens (and the "Try again" button of AuthGate).
// Each constant is one element's class list; write a class in full here, Tailwind finds it by reading this text.

export const LOGIN_SHELL = 'h-dvh overflow-hidden grid [grid-template-columns:1.15fr_1fr] bg-[color:var(--c-surface-2)] max-[900px]:[grid-template-columns:1fr]';
export const LOGIN_ART = "relative flex items-center justify-center py-8 px-10 max-[1100px]:px-6 min-h-0 text-white [background:radial-gradient(circle_at_20%_15%,_rgba(56,_189,_248,_0.28),_transparent_45%),_radial-gradient(circle_at_85%_85%,_rgba(99,_102,_241,_0.3),_transparent_50%),_linear-gradient(160deg,_color-mix(in_srgb,_var(--c-accent)_40%,_#000)_0%,_color-mix(in_srgb,_var(--c-accent)_62%,_#000)_55%,_color-mix(in_srgb,_var(--c-accent2)_50%,_#000)_100%)] overflow-hidden max-[900px]:hidden before:absolute before:inset-0 before:[background-image:linear-gradient(rgba(255,_255,_255,_0.05)_1px,_transparent_1px),_linear-gradient(90deg,_rgba(255,_255,_255,_0.05)_1px,_transparent_1px)] before:[background-size:44px_44px] before:[mask-image:radial-gradient(circle_at_50%_50%,_#000_30%,_transparent_78%)] before:[-webkit-mask-image:radial-gradient(circle_at_50%_50%,_#000_30%,_transparent_78%)] before:content-['']";
export const LOGIN_ART_INNER = 'relative w-full max-w-[640px] max-h-full min-h-0 flex flex-col gap-6';
export const LOGIN_ART_IMAGE = '[flex:1_1_auto] min-h-0 flex justify-center';
export const LOGIN_ART_SVG = 'w-auto! max-w-full h-full! max-h-full [aspect-ratio:640_/_500]';
export const LOGIN_ART_H1 = 'mt-0 mx-0 mb-2.5 text-[34px] max-[1100px]:text-[28px] leading-[1.15] tracking-[-0.5px] [@media(max-height:720px)]:text-[28px]';
export const LOGIN_ART_P = 'm-0 text-[16px] text-[color:rgba(255,_255,_255,_0.82)] max-w-[460px]';
export const LOGIN_PANEL = 'flex items-center justify-center p-6 max-[480px]:p-3 min-h-0 overflow-y-auto [scrollbar-width:none] max-[900px]:[background:linear-gradient(160deg,_color-mix(in_srgb,_var(--c-accent)_40%,_#000)_0%,_color-mix(in_srgb,_var(--c-accent)_62%,_#000)_60%,_color-mix(in_srgb,_var(--c-accent2)_50%,_#000)_100%)] [&::-webkit-scrollbar]:hidden';
export const LOGIN_CARD = 'm-auto w-full max-w-[400px] bg-[color:var(--c-surface)] rounded-[18px] pt-9 px-8 pb-7 max-[480px]:pt-7 max-[480px]:px-5 max-[480px]:pb-5 [box-shadow:0_18px_50px_rgba(15,_23,_42,_0.12)] [@media(max-height:720px)]:pt-6 [@media(max-height:720px)]:px-7 [@media(max-height:720px)]:pb-4.5';
export const LOGIN_LOGO = 'w-14 h-14 rounded-[16px] flex items-center justify-center text-[color:var(--c-on-accent)] [background:linear-gradient(135deg,_var(--c-accent),_var(--c-accent2))] [box-shadow:0_8px_18px_rgba(30,_58,_138,_0.3)] mb-4.5 [@media(max-height:720px)]:w-11.5 [@media(max-height:720px)]:h-11.5 [@media(max-height:720px)]:mb-3';
export const LOGIN_CARD_H2 = 'mt-0 mx-0 mb-1.5 text-[26px] max-[480px]:text-[22px] text-[color:var(--c-text)] [@media(max-height:720px)]:text-[23px]';
export const LOGIN_SUB = 'mt-0 mx-0 mb-6.5 text-[color:var(--c-muted)] text-[14px] [@media(max-height:720px)]:mb-4';
export const LOGIN_LABEL = 'block mt-0 mx-0 mb-1.5 text-[13px] font-semibold text-[color:var(--c-text)]';
export const LOGIN_FIELD = 'relative flex items-center mb-4.5 [@media(max-height:720px)]:mb-3';
export const LOGIN_FIELD_ICON = 'absolute left-[13px] flex text-[color:var(--c-muted)] pointer-events-none';
export const LOGIN_INPUT = 'w-full box-border pt-3 pr-11 pb-3 pl-10.5 text-[15px] max-[768px]:text-[16px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface-2)] border border-[color:var(--c-border-strong)] rounded-[10px] outline-none [transition:border-color_0.15s,_box-shadow_0.15s,_background-color_0.15s] [@media(max-height:720px)]:pt-2.5 [@media(max-height:720px)]:pb-2.5 focus:bg-[color:var(--c-surface)] focus:border-[color:var(--c-accent2)] focus:[box-shadow:0_0_0_4px_rgba(52,_152,_219,_0.18)]';
export const LOGIN_CODE_INPUT = 'tracking-[6px] max-[380px]:tracking-[3px] font-bold';
export const LOGIN_EYE = 'absolute right-2 w-8 h-8 flex items-center justify-center bg-transparent border-none rounded-[8px] text-[color:var(--c-muted)] cursor-pointer hover:bg-[color:var(--c-surface-2)]';
export const LOGIN_SUBMIT_BASE = 'flex items-center justify-center gap-2.5 mt-1.5 text-[15px] font-semibold font-[inherit] text-[color:var(--c-on-accent)] [background:linear-gradient(135deg,_var(--c-accent),_var(--c-accent2))] border-none rounded-[10px] cursor-pointer [box-shadow:0_8px_18px_rgba(37,_99,_235,_0.3)] [transition:transform_0.05s,_box-shadow_0.15s,_opacity_0.15s] enabled:hover:[box-shadow:0_10px_22px_rgba(37,_99,_235,_0.38)] enabled:active:[transform:translateY(1px)] disabled:opacity-[0.75] disabled:cursor-default';
export const LOGIN_SUBMIT = `${LOGIN_SUBMIT_BASE} w-full py-[13px] px-4.5`;   // full width button; a smaller one: LOGIN_SUBMIT_BASE + its own width / padding
export const LOGIN_LINK_BASE = 'block py-1 px-1.5 bg-transparent border-none font-[inherit] leading-[inherit] text-[13px] font-semibold text-[color:var(--c-accent)] cursor-pointer enabled:hover:underline disabled:text-[color:var(--c-muted)] disabled:cursor-default';
export const LOGIN_LINK = `${LOGIN_LINK_BASE} mt-3.5 mx-auto mb-0`;
export const LOGIN_LINK_FLUSH = `${LOGIN_LINK_BASE} m-0`;   // inside the "Forgot password?" row, no margin
export const LOGIN_FORGOT_ROW = 'flex justify-end -mt-2 mx-0 mb-3.5';
export const LOGIN_FOOT = 'mt-5 mx-0 mb-0 text-center text-[12px] text-[color:var(--c-muted)] [@media(max-height:720px)]:mt-3';
export const LOGIN_STATUS = 'min-h-dvh flex items-center justify-center text-[color:var(--c-muted)] bg-[color:var(--c-surface-2)]';
export const LOGIN_SPINNER = 'w-4 h-4 border-2 border-[color:var(--c-on-accent)]/40 border-t-[color:var(--c-on-accent)] rounded-[50%] animate-login-spin motion-reduce:[animation:none]';
export const LA_FLOW = 'animate-la-flow motion-reduce:[animation:none]';
export const LA_WAVE = 'opacity-[0.15] animate-la-wave motion-reduce:[animation:none] motion-reduce:opacity-[0.7]';
export const LA_WAVE_2 = '[animation-delay:0.3s]';
export const LA_WAVE_3 = '[animation-delay:0.6s]';
