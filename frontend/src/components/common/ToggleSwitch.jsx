// The green on / off switch (white knob on the right = on). A real <button role="switch">: Space / Enter toggle it,
// screen readers say "switch, on / off". `busy` keeps it still while the change is being saved.
// The knob is white in every theme (text-white + bg-current, like the white text on the coloured badges), the track follows the theme.
const BASE = 'relative inline-flex shrink-0 items-center w-[50px] h-[28px] p-0 m-0 border-none rounded-[999px] cursor-pointer outline-none [transition:background-color_0.18s] focus-visible:[outline:2px_solid_var(--c-accent)] focus-visible:[outline-offset:2px] disabled:cursor-default disabled:opacity-60';

export default function ToggleSwitch({ checked, onChange, disabled = false, busy = false, label, title }) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={!!checked}
            aria-label={label}
            aria-busy={busy || undefined}
            title={title}
            disabled={disabled || busy}
            onClick={() => onChange(!checked)}
            className={`${BASE} ${checked ? 'bg-[color:var(--c-success)]' : 'bg-[color:var(--c-border-strong)]'}`}
        >
            <span
                aria-hidden="true"
                className={`absolute top-[3px] left-[3px] w-[22px] h-[22px] rounded-full bg-current text-white [box-shadow:0_1px_3px_rgba(0,0,0,0.35)] [transition:transform_0.18s] ${checked ? 'translate-x-[22px]' : 'translate-x-0'}`}
            />
        </button>
    );
}
