import { useEffect, useState } from 'react';
import AuthShell, { AuthLogo, authIcon } from './AuthShell';
import { toast } from '../../utils/toast';
import { LOGIN_CARD, LOGIN_CARD_H2, LOGIN_SUB, LOGIN_LABEL, LOGIN_FIELD, LOGIN_FIELD_ICON, LOGIN_INPUT, LOGIN_CODE_INPUT, LOGIN_EYE, LOGIN_SPINNER, LOGIN_LINK, LOGIN_SUBMIT } from './authClasses';

// Forgot password, step 2 (opened from the email link):
//   1) "Send code": a 6-digit code is emailed
//   2) enter the code and the new password
export default function ResetPasswordPage({ token, onDone }) {
    const [step, setStep] = useState('start');   // start | code
    const [sentTo, setSentTo] = useState('');
    const [code, setCode] = useState('');
    const [password, setPassword] = useState('');
    const [confirm, setConfirm] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [busy, setBusy] = useState(false);
    const [wait, setWait] = useState(0);          // seconds until a new code can be asked for
    const [linkBad, setLinkBad] = useState(false);

    useEffect(() => {
        if (wait <= 0) return;
        const t = setTimeout(() => setWait(w => w - 1), 1000);
        return () => clearTimeout(t);
    }, [wait]);

    const post = async (url, body) => {
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            const err = new Error(data.error || (res.status === 429 ? 'Too many attempts. Please wait a few minutes.' : 'Something went wrong'));
            err.status = res.status;
            throw err;
        }
        return data;
    };

    const fail = (err) => {
        if (/invalid or has expired|new reset link|Too many wrong codes/i.test(err.message)) setLinkBad(true);
        toast.error(err.message === 'Failed to fetch' ? 'Could not reach the server' : err.message);
    };

    const sendCode = async () => {
        if (busy) return;
        setBusy(true);
        try {
            const data = await post('/api/auth/reset/code', { token });
            setSentTo(data.sentTo || 'your email');
            setWait(data.resendSeconds || 60);
            setCode('');
            setStep('code');
            toast.success('Verification code sent');
        } catch (err) {
            fail(err);
        } finally {
            setBusy(false);
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (busy) return;
        if (!/^\d{6}$/.test(code.trim())) { toast.error('Enter the 6-digit code from the email'); return; }
        if (password.length < 8) { toast.error('The new password must be at least 8 characters'); return; }
        if (password !== confirm) { toast.error('The two passwords do not match'); return; }
        setBusy(true);
        try {
            await post('/api/auth/reset', { token, code: code.trim(), password });
            toast.success('Password changed. Please sign in.');
            onDone();
        } catch (err) {
            fail(err);
        } finally {
            setBusy(false);
        }
    };

    const eye = (
        <button
            type="button"
            className={LOGIN_EYE}
            onClick={() => setShowPassword(s => !s)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            title={showPassword ? 'Hide password' : 'Show password'}
        >
            {showPassword
                ? authIcon(<><path d="M17.9 17.9A10.5 10.5 0 0 1 12 20C5 20 1 12 1 12a18 18 0 0 1 5.1-5.9" /><path d="M9.9 4.2A9.8 9.8 0 0 1 12 4c7 0 11 8 11 8a18 18 0 0 1-2.2 3.2" /><line x1="1" y1="1" x2="23" y2="23" /></>)
                : authIcon(<><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z" /><circle cx="12" cy="12" r="3" /></>)}
        </button>
    );
    const lock = authIcon(<><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>);

    return (
        <AuthShell>
            <form className={LOGIN_CARD} onSubmit={handleSubmit} noValidate>
                <AuthLogo>
                    <path d="M12 3 4 6v6c0 5 3.4 8 8 9 4.6-1 8-4 8-9V6z" />
                    <path d="m9 12 2 2 4-4" />
                </AuthLogo>

                {linkBad ? (
                    <>
                        <h2 className={LOGIN_CARD_H2}>Link not valid</h2>
                        <p className={LOGIN_SUB}>This reset link is invalid, has expired or was already used. Please request a new one.</p>
                        <button type="button" className={LOGIN_SUBMIT} onClick={onDone}>Back to sign in</button>
                    </>
                ) : step === 'start' ? (
                    <>
                        <h2 className={LOGIN_CARD_H2}>Verify it&apos;s you</h2>
                        <p className={LOGIN_SUB}>For your security we send a 6-digit verification code to your email. You need it to set a new password.</p>
                        <button type="button" className={LOGIN_SUBMIT} disabled={busy} onClick={sendCode}>
                            {busy ? <span className={LOGIN_SPINNER} aria-hidden="true" /> : null}
                            {busy ? 'Sending...' : 'Send verification code'}
                        </button>
                        <button type="button" className={LOGIN_LINK} onClick={onDone}>Back to sign in</button>
                    </>
                ) : (
                    <>
                        <h2 className={LOGIN_CARD_H2}>Set a new password</h2>
                        <p className={LOGIN_SUB}>We sent a 6-digit code to {sentTo}. It is valid for 10 minutes.</p>

                        <label className={LOGIN_LABEL} htmlFor="reset-code">Verification code</label>
                        <div className={LOGIN_FIELD}>
                            <span className={LOGIN_FIELD_ICON}>{authIcon(<><path d="M12 3 4 6v6c0 5 3.4 8 8 9 4.6-1 8-4 8-9V6z" /></>)}</span>
                            <input
                                id="reset-code"
                                className={`${LOGIN_INPUT} ${LOGIN_CODE_INPUT}`}
                                type="text"
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                autoFocus
                                maxLength={6}
                                value={code}
                                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                                placeholder="000000"
                            />
                        </div>

                        <label className={LOGIN_LABEL} htmlFor="reset-password">New password</label>
                        <div className={LOGIN_FIELD}>
                            <span className={LOGIN_FIELD_ICON}>{lock}</span>
                            <input
                                className={LOGIN_INPUT}
                                id="reset-password"
                                type={showPassword ? 'text' : 'password'}
                                autoComplete="new-password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="At least 8 characters"
                            />
                            {eye}
                        </div>

                        <label className={LOGIN_LABEL} htmlFor="reset-confirm">Confirm new password</label>
                        <div className={LOGIN_FIELD}>
                            <span className={LOGIN_FIELD_ICON}>{lock}</span>
                            <input
                                className={LOGIN_INPUT}
                                id="reset-confirm"
                                type={showPassword ? 'text' : 'password'}
                                autoComplete="new-password"
                                value={confirm}
                                onChange={(e) => setConfirm(e.target.value)}
                                placeholder="Repeat the new password"
                            />
                        </div>

                        <button type="submit" className={LOGIN_SUBMIT} disabled={busy}>
                            {busy ? <span className={LOGIN_SPINNER} aria-hidden="true" /> : null}
                            {busy ? 'Saving...' : 'Change password'}
                        </button>
                        <button type="button" className={LOGIN_LINK} disabled={busy || wait > 0} onClick={sendCode}>
                            {wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'}
                        </button>
                    </>
                )}
            </form>
        </AuthShell>
    );
}
