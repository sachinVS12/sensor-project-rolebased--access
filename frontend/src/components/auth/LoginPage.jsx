import { useState } from 'react';
import AuthShell from './AuthShell';
import ForgotPasswordPage from './ForgotPasswordPage';
import { toast } from '../../utils/toast';
import { navigate } from '../../hooks/useRoute';
import { FORGOT_PATH, LOGIN_PATH } from '../../utils/routes';
import { LOGIN_CARD, LOGIN_LOGO, LOGIN_CARD_H2, LOGIN_SUB, LOGIN_LABEL, LOGIN_FIELD, LOGIN_FIELD_ICON, LOGIN_INPUT, LOGIN_EYE, LOGIN_FORGOT_ROW, LOGIN_FOOT, LOGIN_SPINNER, LOGIN_SUBMIT, LOGIN_LINK_FLUSH } from './authClasses';

// Login page: LoRaWAN illustration on the left, sign-in form on the right (the illustration is hidden on narrow screens).
export default function LoginPage({ onLogin, route = { kind: 'login' } }) {
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [busy, setBusy] = useState(false);
    const view = route.kind === 'forgot' ? 'forgot' : 'login';   // /forgot-password shows the Forgot password form

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (busy) return;
        if (!username.trim() || !password) {
            toast.error('Enter your username or email and your password');
            return;
        }
        setBusy(true);
        try {
            const res = await fetch('/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: username.trim(), password })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || (res.status === 429 ? 'Too many attempts. Please wait a few minutes.' : 'Login failed'));
            onLogin(data.user);   // AuthGate opens the page of the address bar, or the dashboard when the address is /login
        } catch (err) {
            setPassword('');
            toast.error(err.message === 'Failed to fetch' ? 'Could not reach the server' : err.message);
        } finally {
            setBusy(false);
        }
    };

    const icon = (children) => (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
    );

    if (view === 'forgot') return <ForgotPasswordPage onBack={() => navigate(LOGIN_PATH)} />;

    return (
        <AuthShell>
                <form className={LOGIN_CARD} onSubmit={handleSubmit} noValidate>
                    <div className={LOGIN_LOGO} aria-hidden="true">
                        <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M5 12.5a10 10 0 0 1 14 0" />
                            <path d="M8.5 16a5 5 0 0 1 7 0" />
                            <circle cx="12" cy="19.5" r="1.2" fill="currentColor" />
                            <path d="M2 9a14 14 0 0 1 20 0" />
                        </svg>
                    </div>
                    <h2 className={LOGIN_CARD_H2}>Welcome back</h2>
                    <p className={LOGIN_SUB}>Sign in to the sensor dashboard</p>

                    <label className={LOGIN_LABEL} htmlFor="login-username">Username or email</label>
                    <div className={LOGIN_FIELD}>
                        <span className={LOGIN_FIELD_ICON}>{icon(<><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>)}</span>
                        <input
                            className={LOGIN_INPUT}
                            id="login-username"
                            type="text"
                            autoComplete="username"
                            autoFocus
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                            placeholder="Enter your username or email"
                        />
                    </div>

                    <label className={LOGIN_LABEL} htmlFor="login-password">Password</label>
                    <div className={LOGIN_FIELD}>
                        <span className={LOGIN_FIELD_ICON}>{icon(<><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>)}</span>
                        <input
                            className={LOGIN_INPUT}
                            id="login-password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="current-password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Enter your password"
                        />
                        <button
                            type="button"
                            className={LOGIN_EYE}
                            onClick={() => setShowPassword(s => !s)}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            title={showPassword ? 'Hide password' : 'Show password'}
                        >
                            {showPassword
                                ? icon(<><path d="M17.9 17.9A10.5 10.5 0 0 1 12 20C5 20 1 12 1 12a18 18 0 0 1 5.1-5.9" /><path d="M9.9 4.2A9.8 9.8 0 0 1 12 4c7 0 11 8 11 8a18 18 0 0 1-2.2 3.2" /><line x1="1" y1="1" x2="23" y2="23" /></>)
                                : icon(<><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z" /><circle cx="12" cy="12" r="3" /></>)}
                        </button>
                    </div>

                    <div className={LOGIN_FORGOT_ROW}>
                        <button type="button" className={LOGIN_LINK_FLUSH} onClick={() => navigate(FORGOT_PATH)}>Forgot password?</button>
                    </div>

                    <button type="submit" className={LOGIN_SUBMIT} disabled={busy}>
                        {busy ? <span className={LOGIN_SPINNER} aria-hidden="true" /> : null}
                        {busy ? 'Signing in...' : 'Sign in'}
                    </button>

                    <p className={LOGIN_FOOT}>Authorized users only.</p>
                </form>
        </AuthShell>
    );
}
