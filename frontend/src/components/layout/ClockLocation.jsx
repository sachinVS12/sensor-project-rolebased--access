import { useEffect, useState } from 'react';

// Top bar greeting, date and time, in two rounded pills inside a soft frame:
//   [ (pin) Bengaluru, India ]  [ (sun) Good Morning, Admin ]  [ 11:53:12 (4 Dec) ]
// The greeting follows the hour of this computer's clock; the time and date use its language and time zone.
// The place pill is the position of the person looking at the page, not of the server:
//   1. at once, the city from the visitor's IP address (GET /api/geo, works over plain http and for a friend who opens
//      http://<your IP>:<port> - browsers refuse the GPS / Wi-Fi location on such pages);
//   2. click the pill for the exact position from the browser (only on https or localhost, and only if allowed);
//      the coordinates are shown and turned into a place name by the server.
const greetingFor = (hour) => {
    if (hour < 5) return { text: 'Good Night', icon: '\u{1F319}' };        // moon
    if (hour < 12) return { text: 'Good Morning', icon: '\u{1F324}\uFE0F' };   // sun behind small cloud
    if (hour < 17) return { text: 'Good Afternoon', icon: '\u2600\uFE0F' };    // sun
    if (hour < 21) return { text: 'Good Evening', icon: '\u{1F306}' };       // city at dusk
    return { text: 'Good Night', icon: '\u{1F319}' };
};

const zoneCity = () => {
    try {
        return (Intl.DateTimeFormat().resolvedOptions().timeZone || '').split('/').pop().replace(/_/g, ' ');
    } catch {
        return '';
    }
};

const PIN = (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0z" />
        <circle cx="12" cy="10" r="3" />
    </svg>
);

const FRAME = 'flex items-center gap-1.5 p-1 rounded-[18px] bg-[color:var(--c-tint)] border border-[color:var(--c-border)] [font-variant-numeric:tabular-nums] whitespace-nowrap';
const PILL = 'inline-flex items-center gap-2 py-1.5 px-3.5 rounded-[14px] bg-[color:var(--c-surface)] text-[14px]';

export default function ClockLocation({ compact = false, name = '' }) {
    const [now, setNow] = useState(() => new Date());
    const [coords, setCoords] = useState(null);     // { lat, lng, accuracy } exact position from the browser
    const [geo, setGeo] = useState('idle');         // idle | asking | denied | unavailable
    const [place, setPlaceInfo] = useState(null);   // { city, region, country, lat, lng, approximate } from the server
    const [ipFailed, setIpFailed] = useState(false);

    // first guess: the visitor's IP address
    useEffect(() => {
        if (compact) return undefined;   // phones show the time only: no lookup needed
        const ctl = new AbortController();
        fetch('/api/geo', { signal: ctl.signal, credentials: 'same-origin' })
            .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
            .then((d) => { if (d && typeof d.lat === 'number') setPlaceInfo((cur) => cur && !cur.approximate ? cur : d); })
            .catch((err) => { if (err.name !== 'AbortError') setIpFailed(true); });
        return () => ctl.abort();
    }, [compact]);

    useEffect(() => {
        const t = setInterval(() => setNow(new Date()), 1000);
        return () => clearInterval(t);
    }, []);

    const time = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const date = now.toLocaleDateString([], { day: 'numeric', month: 'short' });
    const hello = greetingFor(now.getHours());
    const city = zoneCity();

    const timePill = (
        <span className={`${PILL} max-[480px]:py-1 max-[480px]:px-2.5 max-[480px]:text-[13px]`} title={Intl.DateTimeFormat().resolvedOptions().timeZone}>
            <strong className="text-[color:var(--c-accent)]">{time}</strong>
            <span className="text-[13px] text-[color:var(--c-muted)] max-[480px]:hidden">({date})</span>
        </span>
    );
    if (compact) return <div className={FRAME}>{timePill}</div>;   // phones: the time only

    const locate = () => {
        // browsers only offer the position on https pages and on localhost
        if (!navigator.geolocation || window.isSecureContext === false) { setGeo('unavailable'); return; }
        setGeo('asking');
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                const c = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: Math.round(pos.coords.accuracy || 0) };
                setCoords(c);
                setGeo('idle');
                // name of the exact spot; if that fails the coordinates are still shown
                fetch(`/api/geo?lat=${c.lat}&lng=${c.lng}`, { credentials: 'same-origin' })
                    .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
                    .then((d) => setPlaceInfo({ ...d, approximate: false }))
                    .catch(() => setPlaceInfo((cur) => ({ ...(cur || {}), lat: c.lat, lng: c.lng, approximate: false })));
            },
            (err) => setGeo(err && err.code === 1 ? 'denied' : 'unavailable'),   // 1 = permission denied
            { timeout: 15000, maximumAge: 300000, enableHighAccuracy: false },
        );
    };

    const names = place ? [place.city, place.region && place.region !== place.city ? place.region : '', place.country].filter(Boolean) : [];
    const shortName = place ? [place.city || place.region, place.country].filter(Boolean).join(', ') : '';
    const coordText = coords ? `${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`
        : place && typeof place.lat === 'number' ? `${place.lat.toFixed(4)}, ${place.lng.toFixed(4)}` : '';
    const exact = !!coords;

    let label;
    if (geo === 'asking') label = 'Locating...';
    else if (shortName) label = shortName;
    else if (coords) label = coordText;
    else label = city || (ipFailed ? 'Location' : 'Locating...');

    let hint;
    if (geo === 'denied') hint = 'Location is blocked in the browser (lock icon in the address bar). Showing the place from your IP address. Click to try again';
    else if (geo === 'unavailable') hint = 'The browser cannot give an exact position on this page (it needs https or localhost, and a working location service). Showing the place from your IP address';
    else if (exact) hint = `Exact position from the browser: ${coordText}${coords.accuracy ? ` (about ${coords.accuracy} m)` : ''}${names.length ? ' - ' + names.join(', ') : ''}`;
    else if (place) hint = `Approximate place from your IP address${place.ip ? ' (' + place.ip + ')' : ''}: ${names.join(', ')}${coordText ? ' - ' + coordText : ''}. Click for your exact position`;
    else hint = 'Click to show your exact position';
    const flag = geo === 'denied' || geo === 'unavailable' ? ' *' : '';

    return (
        <div className={FRAME}>
            <button
                type="button"
                onClick={locate}
                title={hint}
                aria-label={`Location: ${label}. ${hint}`}
                className={`${PILL} max-[1000px]:hidden border-none font-[inherit] cursor-pointer text-[color:var(--c-text-2)] hover:text-[color:var(--c-text)]`}
            >
                {PIN}{label}{flag}
            </button>
            <span className={`${PILL} max-[900px]:hidden`}>
                <span aria-hidden="true">{hello.icon}</span>
                <span className="text-[color:var(--c-text-2)] font-medium">{hello.text}{name ? ',' : ''}{name ? <strong className="ml-1 text-[color:var(--c-text)] font-bold capitalize">{name}</strong> : null}</span>
            </span>
            {timePill}
        </div>
    );
}
