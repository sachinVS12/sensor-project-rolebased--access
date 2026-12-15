import ReactDOM from 'react-dom/client';
import AuthGate from './components/auth/AuthGate';
import NotFoundPage from './components/common/NotFoundPage';
import useRoute from './hooks/useRoute';
import { installAuthFetch } from './utils/authFetch';
import { applyTheme, getStoredThemeId, THEME_STORAGE_KEY } from './utils/themes';
import './styles/tailwind.css';

installAuthFetch();

// the chosen theme (Settings > Theme Customizer) is applied before anything is drawn, so the login pages have it too;
// a theme chosen in another tab of the same browser is followed at once
applyTheme(getStoredThemeId());
window.addEventListener('storage', (e) => { if (e.key === THEME_STORAGE_KEY) applyTheme(getStoredThemeId()); });

// The address decides what is shown (see utils/routes.js): the login pages, one of the /admin/... screens,
// or "Page not found" for any other address, so a wrong address never shows the dashboard or the login page.
function Root() {
    const route = useRoute();
    return route.kind === 'notfound' ? <NotFoundPage /> : <AuthGate route={route} />;
}

ReactDOM.createRoot(document.getElementById('root')).render(<Root />);
