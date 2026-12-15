import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import LoginPage from './LoginPage';

// the dashboard code is only downloaded once the person is signed in: the login screen stays small and fast
const loadApp = () => import('../../App');
const App = lazy(loadApp);

// The browser remembers that this person was signed in (only their name and role, never a password or token: the real session is
// the server's cookie). On a refresh the dashboard is then drawn at once while the server confirms the session in the
// background, instead of a "Loading..." screen. If the server says the session ended, the login page replaces it.
const SESSION_HINT_KEY = 'sensors.session';
function readSessionHint() {
    try {
        const u = JSON.parse(localStorage.getItem(SESSION_HINT_KEY));
        return u && typeof u.username === 'string' ? { username: u.username, role: normalizeRole(u.role), name: typeof u.name === 'string' ? u.name : '' } : null;
    } catch { return null; }
}
function writeSessionHint(u) {
    try {
        if (u) localStorage.setItem(SESSION_HINT_KEY, JSON.stringify({ username: u.username, role: normalizeRole(u.role), name: u.name || '' }));
        else localStorage.removeItem(SESSION_HINT_KEY);
    } catch { /* storage blocked: the refresh simply waits for the server's answer */ }
}
const initialHint = readSessionHint();
// start downloading the dashboard code now, in parallel with the session check
if (initialHint) loadApp().catch(() => {});
import ResetPasswordPage from './ResetPasswordPage';
import ToastContainer from '../common/ToastContainer';
import { toast } from '../../utils/toast';
import { syncUserTheme } from '../../utils/themes';
import { navigate } from '../../hooks/useRoute';
import { LOGIN_PATH, RESET_PATH, dashboardPath, normalizeRole } from '../../utils/routes';
import { LOGIN_STATUS, LOGIN_SUBMIT_BASE } from './authClasses';

// Shows the login page until the server confirms a session (cookie), then the page of the address bar
// (for example /admin/task). Signed out on an /admin/... address: the login page is shown on that same address and,
// after signing in, the same page opens.
// Roles: the admin works under /admin/..., a manager under /manager/... and a user under /user/... (Dashboard, Tabular View and
// Graph View only). An address of another role is replaced by the dashboard of the person who is signed in.
export default function AuthGate({ route }) {
    const [status, setStatus] = useState(initialHint ? 'in' : 'loading');   // loading | in | out | unreachable
    const [user, setUser] = useState(initialHint);
    const confirmed = useRef(false);   // true once the server has confirmed the session in this page load (a remembered session is not yet confirmed)
    // the e-mailed reset link opens /reset-password?token=<token> (links sent earlier use /?reset=<token>);
    // the token is kept here and removed from the address bar
    const [resetToken, setResetToken] = useState(() => {
        const q = new URLSearchParams(window.location.search);
        return q.get('token') || q.get('reset') || '';
    });
    useEffect(() => {
        const q = new URLSearchParams(window.location.search);
        if (q.has('token') || q.has('reset')) {
            navigate(resetToken ? RESET_PATH : window.location.pathname, { replace: true });
        }
    }, []);

    const checkSession = useCallback(async () => {
        // when the screen is already showing the app (remembered session) it stays; nothing flashes while the server answers
        setStatus(s => (s === 'in' ? s : 'loading'));
        try {
            const res = await fetch('/api/auth/me');
            if (res.ok) {
                const { user: u } = await res.json();
                writeSessionHint(u);
                confirmed.current = true;
                setUser(u);
                setStatus('in');
                // the user's saved theme: the theme chosen last time is already painted from this browser's copy,
                // so a different one saved on the server is applied in the background
                syncUserTheme().catch(() => {});
            } else {
                writeSessionHint(null);
                setUser(null);
                setStatus('out');
            }
        } catch {
            // server not reachable: with a remembered session the app stays (its pages report their own errors)
            setStatus(s => (s === 'in' ? s : 'unreachable'));
        }
    }, []);

    useEffect(() => { checkSession(); }, [checkSession]);

    // a data request was answered with 401: the session ended
    useEffect(() => {
        const onExpired = () => {
            writeSessionHint(null);
            setUser(null);
            setStatus(s => {
                if (s === 'in' && confirmed.current) toast.warning('Your session has ended. Please sign in again.');
                return 'out';
            });
        };
        window.addEventListener('auth-expired', onExpired);
        return () => window.removeEventListener('auth-expired', onExpired);
    }, []);

    const handleLogin = async (u) => {
        await syncUserTheme();   // the theme this user chose last time, from the server
        writeSessionHint(u);
        confirmed.current = true;
        setUser(u);
        setStatus('in');
    };

    const handleLogout = async () => {
        try {
            await fetch('/api/auth/logout', { method: 'POST' });
        } catch { /* the cookie is cleared by the server; if it was unreachable the session simply times out */ }
        writeSessionHint(null);
        confirmed.current = false;
        setUser(null);
        setStatus('out');
        navigate(LOGIN_PATH, { replace: true });
    };

    const role = normalizeRole(user && user.role);
    // a screen of the signed-in person's own role (the add / edit tenant page is a screen too)
    const isScreen = (route.kind === 'page' || route.kind === 'payload' || route.kind === 'tenant') && (route.role || 'admin') === role;
    const needsRedirect =
        (status === 'in' && !isScreen && !resetToken) ||                  // signed in on "/", "/login", ...: go to the dashboard
        (status === 'out' && route.kind === 'root');                      // signed out on "/": go to the login address

    useEffect(() => {
        if (status === 'in' && !isScreen && !resetToken) navigate(dashboardPath(role), { replace: true });
        else if (status === 'out' && route.kind === 'root' && !resetToken) navigate(LOGIN_PATH, { replace: true });
    }, [status, route.kind, isScreen, resetToken, role]);

    if (resetToken && status !== 'loading') {
        return <ResetPasswordPage token={resetToken} onDone={() => { setResetToken(''); navigate(LOGIN_PATH, { replace: true }); }} />;
    }
    if (status === 'in') {
        return needsRedirect ? null : (
            <Suspense fallback={null}>
                <App user={user} onLogout={handleLogout} />
            </Suspense>
        );
    }
    if (status === 'out') return <LoginPage onLogin={handleLogin} route={route} />;

    return (
        <div className={LOGIN_STATUS}>
            <ToastContainer />
            {status === 'loading' ? null : (
                <div className="text-center">
                    <p>Could not reach the server.</p>
                    <button className={`${LOGIN_SUBMIT_BASE} w-auto py-2.5 px-7`} onClick={checkSession}>Try again</button>
                </div>
            )}
        </div>
    );
}
