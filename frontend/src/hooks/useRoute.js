import { useEffect, useState } from 'react';
import { resolveRoute } from '../utils/routes';

// Opens an address inside the site without reloading the page (and keeps the browser's back button working).
// path may carry a query string, e.g. navigate('/admin/task?x=1').
export function navigate(path, { replace = false } = {}) {
    if (window.location.pathname + window.location.search === path) return;
    window.history[replace ? 'replaceState' : 'pushState'](null, '', path);
    window.dispatchEvent(new Event('app-navigate'));
}

// The route of the address bar right now; it changes on navigate() and on the browser's back / forward buttons.
export default function useRoute() {
    const [route, setRoute] = useState(() => resolveRoute(window.location.pathname));
    useEffect(() => {
        const update = () => setRoute(resolveRoute(window.location.pathname));
        window.addEventListener('popstate', update);
        window.addEventListener('app-navigate', update);
        update();   // the address may have changed between the first render and now
        return () => {
            window.removeEventListener('popstate', update);
            window.removeEventListener('app-navigate', update);
        };
    }, []);
    return route;
}
