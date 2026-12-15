import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '../../utils/toast';
import { fetchLockStatus, lockChirpstack, unlockChirpstack } from '../../utils/chirpstackSettings';

// The password lock in front of a settings tab that shows secrets. It uses the server-side lock of the Settings page
// (services/settingsLock.js): the password is checked by the SERVER, which then sets a short-lived cookie. Nothing behind the gate is
// requested before that. children({ onLocked, onLockNow }) is shown after unlocking: call onLocked() when the server answers
// { locked: true } (the minutes are over), onLockNow() for the Lock button.
const LABEL = 'block mb-1.5 text-left text-[11px] font-bold uppercase tracking-[0.04em] text-[color:var(--c-muted)]';
const FIELD = 'block w-full h-10 py-0 px-3 m-0 box-border border border-[color:var(--c-border)] rounded-[4px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface-2)] outline-none focus:border-[color:var(--c-accent2)] focus:bg-[color:var(--c-surface)]';
const BTN = 'inline-flex items-center justify-center gap-2 h-10 py-0 px-6 w-full font-[inherit] text-[13px] font-bold uppercase tracking-[0.05em] rounded-[4px] cursor-pointer disabled:opacity-[0.65] disabled:cursor-default';

export const PadlockIcon = ({ size = 28 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="4" y="11" width="16" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
);

function LockScreen({ title, separatePassword, minutes, notice, onUnlocked }) {
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    const submit = async (e) => {
        e.preventDefault();
        if (!password) { setError('Enter the password'); return; }
        setBusy(true);
        setError('');
        const r = await unlockChirpstack(password);
        setBusy(false);
        setPassword('');   // never keep it in the page
        if (!r.ok) { setError(r.error); return; }
        onUnlocked(r.data);
    };

    return (
        <form onSubmit={submit} noValidate className="max-w-[420px] mx-auto py-8 max-[480px]:py-4 text-center">
            <div className="mx-auto mb-4 w-16 h-16 rounded-full inline-flex items-center justify-center text-[color:var(--c-accent2)] bg-[color:var(--c-tint)] border border-[color:var(--c-border)]"><PadlockIcon /></div>
            <h3 className="m-0 text-[18px] max-[480px]:text-[16px] font-bold text-[color:var(--c-text)]">{title} is locked</h3>
            <p className="mt-2 mx-0 mb-5 text-[14px] max-[480px]:text-[13px] text-[color:var(--c-muted)]">
                Enter the {separatePassword ? 'settings' : 'admin'} password to open it. It locks again when you leave this tab{minutes ? ` or after ${minutes} minutes` : ''}.
            </p>
            {notice && !error && <p className="mt-0 mx-0 mb-3 text-[13px] font-semibold text-[color:var(--c-warning)]" role="status">{notice}</p>}
            <label className={LABEL} htmlFor="gate-unlock">Password</label>
            <input id="gate-unlock" className={`${FIELD} ${error ? 'border-[color:var(--c-danger)]!' : ''}`} type="password" autoFocus autoComplete="new-password" spellCheck={false} maxLength={1000} placeholder="Enter the password" value={password} onChange={(e) => { setPassword(e.target.value); setError(''); }} />
            {error && <p className="mt-1.5 mx-0 mb-0 text-left text-[12px] text-[color:var(--c-danger)]" role="alert">{error}</p>}
            <button type="submit" disabled={busy} className={`${BTN} mt-4 text-[color:var(--c-on-accent)] bg-[color:var(--c-accent)] border-none hover:bg-[color:var(--c-accent-hover)]`}>
                <PadlockIcon size={16} /> {busy ? 'Checking...' : 'Unlock'}
            </button>
        </form>
    );
}

export default function UnlockGate({ title, children }) {
    const [phase, setPhase] = useState('checking');   // checking | locked | open
    const [lock, setLock] = useState({ separatePassword: false, minutes: 0 });
    const [notice, setNotice] = useState('');
    const opened = useRef(false);                      // the server holds an unlock cookie from this tab
    const timer = useRef(null);

    const closeLocal = useCallback((message = '') => {
        clearTimeout(timer.current);
        opened.current = false;
        setNotice(message);
        setPhase('locked');   // everything behind the gate unmounts, so shown tokens leave the page with it
    }, []);

    useEffect(() => {
        let alive = true;
        fetchLockStatus().then((r) => {
            if (!alive) return;
            if (!r.ok) { setNotice(r.error); setPhase('locked'); return; }
            setLock(r.data);
            setPhase(r.data.required ? 'locked' : 'open');
        });
        return () => {
            alive = false;
            clearTimeout(timer.current);
            if (opened.current) lockChirpstack();   // leaving the tab closes it again on the server
        };
    }, []);

    const onUnlocked = (data) => {
        opened.current = true;
        setNotice('');
        setPhase('open');
        const ms = data && data.expiresAt ? new Date(data.expiresAt).getTime() - Date.now() : 0;
        if (ms > 0) timer.current = setTimeout(() => closeLocal(`Locked again after ${lock.minutes || 'a few'} minutes. Enter the password to continue.`), ms);
    };
    const onLocked = useCallback(() => {
        toast.warning('Locked again. Enter the password to continue.');
        closeLocal();
    }, [closeLocal]);
    const onLockNow = async () => {
        await lockChirpstack();
        closeLocal();
        toast.success('Locked.');
    };

    if (phase === 'checking') return null;
    if (phase === 'locked') return <LockScreen title={title} separatePassword={lock.separatePassword} minutes={lock.minutes} notice={notice} onUnlocked={onUnlocked} />;
    return children({ onLocked, onLockNow });
}
