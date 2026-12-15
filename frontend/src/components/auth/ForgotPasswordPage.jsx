import { useState } from 'react';
import AuthShell, { AuthLogo, authIcon } from './AuthShell';
import { toast } from '../../utils/toast';
import { LOGIN_CARD, LOGIN_CARD_H2, LOGIN_SUB, LOGIN_LABEL, LOGIN_FIELD, LOGIN_FIELD_ICON, LOGIN_INPUT, LOGIN_SPINNER, LOGIN_LINK, LOGIN_SUBMIT } from './authClasses';

// Forgot password, step 1: enter the username or email, a reset link is sent by email.
export default function ForgotPasswordPage({ onBack }) {
    const [identifier, setIdentifier] = useState('');
    const [busy, setBusy] = useState(false);
    const [sent, setSent] = useState(false);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (busy) return;
        if (!identifier.trim()) {
            toast.error('Enter your username or email');
            return;
        }
        setBusy(true);
        try {
            const res = await fetch('/api/auth/forgot', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ identifier: identifier.trim() })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || (res.status === 429 ? 'Too many attempts. Please wait a few minutes.' : 'Could not send the reset link'));
            setSent(true);
        } catch (err) {
            toast.error(err.message === 'Failed to fetch' ? 'Could not reach the server' : err.message);
        } finally {
            setBusy(false);
        }
    };

    return (
        <AuthShell>
            <form className={LOGIN_CARD} onSubmit={handleSubmit} noValidate>
                <AuthLogo>
                    <rect x="4" y="11" width="16" height="10" rx="2" />
                    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
                </AuthLogo>

                {sent ? (
                    <>
                        <h2 className={LOGIN_CARD_H2}>Check your email</h2>
                        <p className={LOGIN_SUB}>If that account exists, we sent a password reset link to its email address. The link works for a short time only.</p>
                        <button type="button" className={LOGIN_SUBMIT} onClick={onBack}>Back to sign in</button>
                    </>
                ) : (
                    <>
                        <h2 className={LOGIN_CARD_H2}>Forgot password?</h2>
                        <p className={LOGIN_SUB}>Enter your username or email and we will send you a reset link.</p>

                        <label className={LOGIN_LABEL} htmlFor="forgot-identifier">Username or email</label>
                        <div className={LOGIN_FIELD}>
                            <span className={LOGIN_FIELD_ICON}>{authIcon(<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>)}</span>
                            <input
                                className={LOGIN_INPUT}
                                id="forgot-identifier"
                                type="text"
                                autoComplete="username"
                                autoFocus
                                value={identifier}
                                onChange={(e) => setIdentifier(e.target.value)}
                                placeholder="Enter your username or email"
                            />
                        </div>

                        <button type="submit" className={LOGIN_SUBMIT} disabled={busy}>
                            {busy ? <span className={LOGIN_SPINNER} aria-hidden="true" /> : null}
                            {busy ? 'Sending...' : 'Send reset link'}
                        </button>
                        <button type="button" className={LOGIN_LINK} onClick={onBack}>Back to sign in</button>
                    </>
                )}
            </form>
        </AuthShell>
    );
}
