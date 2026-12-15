// Repeat fn every ms milliseconds, but only while the browser tab is visible: a tab in the background does not hit the
// server or redraw the page. When the tab comes back, fn runs at once so the screen is fresh. Returns a stop function.
export function startPolling(fn, ms) {
    const tick = () => { if (!document.hidden) fn(); };
    const timer = setInterval(tick, ms);
    document.addEventListener('visibilitychange', tick);
    return () => {
        clearInterval(timer);
        document.removeEventListener('visibilitychange', tick);
    };
}
