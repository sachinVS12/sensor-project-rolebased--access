import { toast } from '../../utils/toast';
import { copyText } from '../../utils/keys';

const LABEL = 'block mb-1.5 text-left text-[13px] font-semibold text-[color:var(--c-text-2)]';
const INPUT = 'block w-full h-9.5 py-0 pl-2.5 pr-21 m-0 box-border border border-[color:var(--c-border-strong)] rounded-[6px] text-[14px] text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none [font-family:Consolas,_Menlo,_monospace]';

const Icon = ({ children }) => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);

// A text box for an identifier / key with a "generate a new one" icon and a "copy" icon on its right (like ChirpStack).
// onGenerate = undefined hides the generate icon. generateDisabledReason = shows it greyed out with that tooltip.
export default function KeyField({ label, hint, name, value, onChange, onGenerate, generateDisabledReason, maxLength, placeholder }) {
    const copy = async () => {
        if (!value) return toast.error('Nothing to copy yet');
        const ok = await copyText(value);
        if (ok) toast.success(`${label} copied`); else toast.error('Could not copy');
    };
    return (
        <div className="mb-4">
            <label className={LABEL} htmlFor={`key-${name}`}>
                {label}{hint ? <span className="font-normal text-[color:var(--c-muted)] text-[12px]"> {hint}</span> : null}
            </label>
            <div className="relative">
                <input
                    id={`key-${name}`}
                    type="text"
                    name={name}
                    value={value}
                    onChange={onChange}
                    maxLength={maxLength}
                    placeholder={placeholder}
                    autoComplete="off"
                    spellCheck={false}
                    className={INPUT}
                />
                <div className="absolute right-1.5 top-0 h-full flex items-center gap-0.5">
                    {(onGenerate || generateDisabledReason) && (
                        <button type="button" className={`border-none bg-transparent p-1.5 flex items-center text-[color:var(--c-text)] ${onGenerate ? 'opacity-100' : 'opacity-[0.35]'} ${onGenerate ? 'cursor-pointer' : 'cursor-not-allowed'}`}
                            onClick={onGenerate} disabled={!onGenerate} title={onGenerate ? `Generate a new ${label}` : generateDisabledReason} aria-label={`Generate a new ${label}`}>
                            <Icon><path d="M21 12a9 9 0 1 1-3-6.7" /><path d="M21 3v6h-6" /></Icon>
                        </button>
                    )}
                    <button type="button" className="border-none bg-transparent cursor-pointer p-1.5 flex items-center text-[color:var(--c-text)]" onClick={copy} title={`Copy ${label}`} aria-label={`Copy ${label}`}>
                        <Icon><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></Icon>
                    </button>
                </div>
            </div>
        </div>
    );
}
