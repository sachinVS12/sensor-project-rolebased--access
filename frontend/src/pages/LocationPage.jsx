import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { chirpstackNote } from '../utils/chirpstack';
import { toast } from '../utils/toast';
import { confirmDialog } from '../utils/confirm';
import { pageClass } from '../utils/layout';
import { startPolling } from '../utils/polling';

// OpenStreetMap tiles (allowed in the server's Content-Security-Policy: backend/src/middleware/security.js)
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors';
const WORLD_VIEW = { center: [20, 0], zoom: 2 };
const REFRESH_MS = 15000;
const COLOR = { active: '#27ae60', offline: '#e74c3c' };   // same colours as the Dashboard

// Leaflet draws its own white popups / buttons: these classes repaint them with the theme (and darken the tiles of a dark theme)
const MAP_THEME = [
    'w-full h-[62dvh] min-h-[320px] max-[480px]:h-[55dvh] rounded-[8px] border border-[color:var(--c-border)] z-0 bg-[color:var(--c-surface-2)]',
    '[&_.leaflet-tile-pane]:[filter:var(--c-map-filter)]',
    '[&_.leaflet-popup-content-wrapper]:bg-[color:var(--c-surface)] [&_.leaflet-popup-content-wrapper]:text-[color:var(--c-text)]',
    '[&_.leaflet-popup-tip]:bg-[color:var(--c-surface)]',
    '[&_.leaflet-tooltip]:bg-[color:var(--c-surface)] [&_.leaflet-tooltip]:text-[color:var(--c-text)] [&_.leaflet-tooltip]:border-[color:var(--c-border-strong)]',
    '[&_.leaflet-tooltip-right]:before:border-r-[color:var(--c-surface)] [&_.leaflet-tooltip-left]:before:border-l-[color:var(--c-surface)]',
    '[&_.leaflet-bar_a]:bg-[color:var(--c-surface)] [&_.leaflet-bar_a]:text-[color:var(--c-text)] [&_.leaflet-bar_a]:border-b-[color:var(--c-border)] [&_.leaflet-bar_a:hover]:bg-[color:var(--c-surface-2)]',
    '[&_.leaflet-bar]:border-[color:var(--c-border-strong)]',
    '[&_.leaflet-control-attribution]:bg-[color:color-mix(in_srgb,var(--c-surface)_82%,transparent)] [&_.leaflet-control-attribution]:text-[color:var(--c-text-2)] [&_.leaflet-control-attribution_a]:text-[color:var(--c-accent)]',
].join(' ');

const hasLocation = (g) => typeof g.latitude === 'number' && typeof g.longitude === 'number';
const fmtCoord = (n) => n.toFixed(6);   // latitude / longitude as shown: 6 decimals is about 10 cm
// text typed in a coordinate box -> number, or NaN when empty / not a number / outside min..max
const parseCoord = (text, min, max) => {
    const t = String(text).trim();
    if (t === '') return NaN;
    const n = Number(t);
    return Number.isFinite(n) && n >= min && n <= max ? n : NaN;
};
const seenDate = (g) => (g.lastSeen ? new Date(g.lastSeen).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '-');
const seenTime = (g) => (g.lastSeen ? new Date(g.lastSeen).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '-');
const seenText = (g) => (g.lastSeen ? new Date(g.lastSeen).toLocaleString() : 'Never');

// ChirpStack-style gateway marker: a map pin with a white Wi-Fi symbol, green when active and red when offline.
// The tip of the pin is the exact gateway position (iconAnchor).
const pinIcon = (color) => L.divIcon({
    className: 'drop-shadow-[0_2px_3px_rgba(0,0,0,0.45)]',   // replaces Leaflet's white square icon background
    iconSize: [32, 42],
    iconAnchor: [16, 42],
    popupAnchor: [0, -38],
    tooltipAnchor: [14, -26],
    html: `<svg width="32" height="42" viewBox="0 0 32 42" aria-hidden="true">
        <path d="M16 1C7.7 1 1 7.7 1 16c0 10.5 15 25 15 25s15-14.5 15-25C31 7.7 24.3 1 16 1z" fill="${color}" stroke="#ffffff" stroke-width="1.5"/>
        <circle cx="16" cy="21" r="2" fill="#ffffff"/>
        <path d="M12.46 17.46A5 5 0 0 1 19.54 17.46M9.64 14.64A9 9 0 0 1 22.36 14.64" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>
    </svg>`,
});

// Popup of a marker, built from DOM nodes (textContent) so a gateway name can never inject HTML
function buildPopup(g, onMove) {
    const box = document.createElement('div');
    const line = (text, bold) => {
        const el = document.createElement('div');
        el.textContent = text;
        if (bold) el.className = 'font-bold';
        box.appendChild(el);
    };
    line(g.name, true);
    line(`EUI: ${g.eui}`);
    line(`Status: ${g.status === 'active' ? 'Active' : 'Offline'}`);
    line(`Date: ${seenDate(g)}`);
    line(`Time: ${seenTime(g)}`);
    line(`Latitude: ${fmtCoord(g.latitude)}`);
    line(`Longitude: ${fmtCoord(g.longitude)}`);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Move on map';
    btn.className = 'mt-1.5 py-1 px-2.5 border-none rounded-[6px] bg-[color:var(--c-accent)] text-[color:var(--c-on-accent)] cursor-pointer font-[inherit]';
    btn.addEventListener('click', onMove);
    box.appendChild(btn);
    return box;
}

// Location Page - ChirpStack-style gateway map. Gateways with a location are shown as green (active) / red (offline) markers;
// a gateway without one is placed by choosing "Set location" and clicking the map. Data: GET /api/gateways/map, PUT /api/gateways/:id/location
export default function LocationPage({ isCollapsed }) {
    const [gateways, setGateways] = useState([]);
    const [activeMinutes, setActiveMinutes] = useState(15);
    const [loaded, setLoaded] = useState(false);
    const [loadError, setLoadError] = useState('');
    const [placingId, setPlacingId] = useState(null);   // gateway that waits for a click on the map
    const [saving, setSaving] = useState(false);
    const [draft, setDraft] = useState({});        // coordinates typed in the table: gateway id -> { lat, lng } (text)

    const mapEl = useRef(null);
    const map = useRef(null);
    const layer = useRef(null);
    const markers = useRef(new Map());      // gateway id -> marker
    const focusRef = useRef(null);          // gateway to bring into view after its coordinates were saved
    const lastJson = useRef('');            // the markers are only rebuilt when the data really changed (an open popup stays open)
    const fitted = useRef(false);           // the map zooms to the gateways once, not on every refresh
    const placingRef = useRef(null);        // the map click handler is created once, so it reads the current values from refs
    const savingRef = useRef(false);
    const saveRef = useRef(null);
    placingRef.current = placingId;

    const load = useCallback(async () => {
        try {
            const res = await fetch('/api/gateways/map');
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'Failed to load gateway locations');
            const list = Array.isArray(data.gateways) ? data.gateways : [];
            const json = JSON.stringify(list);
            if (json !== lastJson.current) {
                lastJson.current = json;
                setGateways(list);
            }
            if (data.activeMinutes) setActiveMinutes(data.activeMinutes);
            setLoadError('');
        } catch (err) {
            setLoadError(err.message || 'Failed to connect to server');
        } finally {
            setLoaded(true);
        }
    }, []);

    useEffect(() => {
        load();
        const stopPolling = startPolling(load, REFRESH_MS);
        return () => stopPolling();
    }, [load]);

    // Saves (or, with null, removes) the location of one gateway
    const saveLocation = async (id, latitude, longitude) => {
        if (savingRef.current) return;
        savingRef.current = true;
        setSaving(true);
        try {
            const res = await fetch(`/api/gateways/${id}/location`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ latitude, longitude }),
            });
            const result = await res.json().catch(() => ({}));
            if (res.ok) {
                toast.success((latitude === null ? 'Location removed.' : 'Location saved.') + chirpstackNote(result.chirpstack));
                setPlacingId(null);
                setDraft((prev) => { const next = { ...prev }; delete next[id]; return next; });
                await load();
            } else {
                toast.error(result.error || 'Failed to save location');
            }
        } catch (err) {
            console.error('Error saving location:', err);
            toast.error('Failed to connect to server');
        } finally {
            savingRef.current = false;
            setSaving(false);
        }
    };
    saveRef.current = saveLocation;

    const clearLocation = async (g) => {
        const ok = await confirmDialog({
            title: 'Remove location?',
            message: `${g.name} will no longer be shown on the map. If ChirpStack sync is on, its location there is reset to 0, 0.`,
            confirmText: 'Remove',
        });
        if (ok) saveLocation(g.id, null, null);
    };

    // ── the map (created once) ───────────────────────────
    useEffect(() => {
        const m = L.map(mapEl.current, { worldCopyJump: true }).setView(WORLD_VIEW.center, WORLD_VIEW.zoom);
        L.tileLayer(TILE_URL, { maxZoom: 19, attribution: TILE_ATTRIBUTION, referrerPolicy: 'strict-origin-when-cross-origin' }).addTo(m);
        layer.current = L.layerGroup().addTo(m);
        m.on('click', (e) => {
            const id = placingRef.current;
            if (!id) return;
            const p = e.latlng.wrap();   // clicking a repeated copy of the world still gives a longitude of -180..180
            const round = (n) => Math.round(n * 1e6) / 1e6;
            saveRef.current(id, round(p.lat), round(p.lng));
        });
        map.current = m;
        // the page area changes size when the sidebar collapses or the window is resized
        const ro = new ResizeObserver(() => m.invalidateSize());
        ro.observe(mapEl.current);
        const markerMap = markers.current;
        return () => {
            ro.disconnect();
            m.remove();
            map.current = null;
            layer.current = null;
            markerMap.clear();
            fitted.current = false;
        };
    }, []);

    // crosshair + Esc while a gateway waits for its place on the map
    useEffect(() => {
        const m = map.current;
        if (!m) return undefined;
        m.getContainer().style.cursor = placingId ? 'crosshair' : '';
        if (!placingId) return undefined;
        const onKey = (e) => { if (e.key === 'Escape') setPlacingId(null); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [placingId]);

    // ── markers follow the data ──────────────────────────
    useEffect(() => {
        if (!map.current || !layer.current) return;
        layer.current.clearLayers();
        markers.current.clear();
        const located = gateways.filter(hasLocation);
        for (const g of located) {
            const color = COLOR[g.status] || COLOR.offline;
            const marker = L.marker([g.latitude, g.longitude], { icon: pinIcon(color), title: g.name, riseOnHover: true });
            marker.bindTooltip(g.name, { direction: 'right' });
            marker.bindPopup(buildPopup(g, () => { map.current.closePopup(); setPlacingId(g.id); }));
            marker.addTo(layer.current);
            markers.current.set(g.id, marker);
        }
        const focusId = focusRef.current;
        if (focusId && markers.current.has(focusId)) {
            focusRef.current = null;
            const m = markers.current.get(focusId).getLatLng();
            map.current.setView(m, Math.max(map.current.getZoom(), 13));
        }
        if (!fitted.current && located.length > 0) {
            fitted.current = true;
            if (located.length === 1) map.current.setView([located[0].latitude, located[0].longitude], 13);
            else map.current.fitBounds(L.latLngBounds(located.map((g) => [g.latitude, g.longitude])), { padding: [40, 40], maxZoom: 15 });
        }
    }, [gateways]);

    const showOnMap = (g) => {
        const marker = markers.current.get(g.id);
        if (!marker || !map.current) return;
        map.current.setView([g.latitude, g.longitude], Math.max(map.current.getZoom(), 13));
        marker.openPopup();
    };

    const placing = gateways.find((g) => g.id === placingId) || null;
    const located = gateways.filter(hasLocation);
    const activeCount = gateways.filter((g) => g.status === 'active').length;

    const smallBtn = 'h-8 py-0 px-3 border-none rounded-[6px] text-[13px] font-semibold text-white cursor-pointer disabled:opacity-[0.5] disabled:cursor-not-allowed';

    return (
        <div className={pageClass(isCollapsed)}>
            <h2 className="mb-7.5">Gateway Location</h2>

            <div className="bg-[color:var(--c-surface)] rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)] p-6 max-[480px]:p-3">
                <h3 className="mt-0 mx-0 mb-1.5 text-[color:var(--c-text-2)]">Gateway Coordinates</h3>
                <p className="text-[12px] mt-0 mx-0 mb-3.5 text-[color:var(--c-muted)]">
                    Type the latitude (-90 to 90) and longitude (-180 to 180) of a gateway in decimal degrees and press Save, or place it by clicking the map. Date and Time are when the gateway last forwarded an uplink.
                </p>
                <div className="overflow-x-auto">
                    <table className="w-full border-collapse min-w-[860px]">
                        <thead>
                            <tr>
                                {['Gateway', 'Status', 'Latitude', 'Longitude', 'Date', 'Time', 'Action'].map((h) => (
                                    <th key={h} className="bg-[color:var(--c-header)] text-[color:var(--c-on-header)] py-3 px-2.5 text-left font-bold text-[14px] border-b-2 border-b-[color:var(--c-header-line)]">{h}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {gateways.length === 0 && (
                                <tr><td colSpan={7} className="p-5 text-center text-[14px] text-[color:var(--c-muted)]">{loaded ? 'No gateways' : 'Loading...'}</td></tr>
                            )}
                            {gateways.map((g) => {
                                const d = draft[g.id] || {};
                                const latText = d.lat ?? (g.latitude ?? '');
                                const lngText = d.lng ?? (g.longitude ?? '');
                                const lat = parseCoord(latText, -90, 90);
                                const lng = parseCoord(lngText, -180, 180);
                                const edited = d.lat !== undefined || d.lng !== undefined;
                                const valid = !Number.isNaN(lat) && !Number.isNaN(lng);
                                const save = () => {
                                    if (!valid || saving) return;
                                    focusRef.current = g.id;
                                    saveLocation(g.id, Math.round(lat * 1e6) / 1e6, Math.round(lng * 1e6) / 1e6);
                                };
                                const box = (value, field, bad, label) => (
                                    <input
                                        type="number"
                                        step="any"
                                        inputMode="decimal"
                                        value={value}
                                        aria-label={`${label} of ${g.name}`}
                                        placeholder={label}
                                        onChange={(e) => setDraft((prev) => ({ ...prev, [g.id]: { ...prev[g.id], [field]: e.target.value } }))}
                                        onKeyDown={(e) => { if (e.key === 'Enter') save(); }}
                                        className={`w-full min-w-[130px] py-2 px-2.5 rounded-[6px] border text-[14px] font-[inherit] bg-[color:var(--c-surface)] text-[color:var(--c-text)] outline-none focus:border-[color:var(--c-accent)] ${bad ? 'border-[color:var(--c-danger)]' : 'border-[color:var(--c-border-strong)]'}`}
                                    />
                                );
                                return (
                                    <tr key={g.id} className="border-b border-b-[color:var(--c-border)]">
                                        <td className="py-2.5 px-2.5 text-[14px] text-[color:var(--c-text)]">
                                            <div className="font-semibold">{g.name}</div>
                                            <div className="text-[12px] text-[color:var(--c-muted)] break-all">{g.eui}</div>
                                        </td>
                                        <td className="py-2.5 px-2.5 text-[14px] text-[color:var(--c-text-2)] whitespace-nowrap">
                                            <span className={`inline-block w-2.5 h-2.5 mr-1.5 rounded-[50%] ${g.status === 'active' ? 'bg-[#27ae60]' : 'bg-[#e74c3c]'}`} />
                                            {g.status === 'active' ? 'Active' : 'Offline'}
                                        </td>
                                        <td className="py-2.5 px-2.5">{box(latText, 'lat', String(latText).trim() !== '' && Number.isNaN(lat), 'Latitude')}</td>
                                        <td className="py-2.5 px-2.5">{box(lngText, 'lng', String(lngText).trim() !== '' && Number.isNaN(lng), 'Longitude')}</td>
                                        <td className="py-2.5 px-2.5 text-[14px] text-[color:var(--c-text-2)] whitespace-nowrap">{seenDate(g)}</td>
                                        <td className="py-2.5 px-2.5 text-[14px] text-[color:var(--c-text-2)] whitespace-nowrap">{seenTime(g)}</td>
                                        <td className="py-2.5 px-2.5 whitespace-nowrap">
                                            <button type="button" className={`${smallBtn} bg-[#27ae60]`} disabled={!edited || !valid || saving} onClick={save}>Save</button>
                                            {edited && <button type="button" className={`${smallBtn} bg-[#95a5a6] ml-1.5`} disabled={saving} onClick={() => setDraft((prev) => { const next = { ...prev }; delete next[g.id]; return next; })}>Reset</button>}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>

            <div className="mt-6 bg-[color:var(--c-surface)] rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)] p-6 max-[480px]:p-3">
                <div className="flex items-center flex-wrap gap-x-4 gap-y-2 mb-3.5">
                    <h3 className="m-0 text-[color:var(--c-text-2)]">Gateway Map</h3>
                    <span className="flex-1" />
                    <span className="inline-flex items-center gap-1.5 text-[13px] text-[color:var(--c-text-2)]"><span className="w-3 h-3 rounded-[50%] bg-[#27ae60]" />Active ({activeCount})</span>
                    <span className="inline-flex items-center gap-1.5 text-[13px] text-[color:var(--c-text-2)]"><span className="w-3 h-3 rounded-[50%] bg-[#e74c3c]" />Offline ({gateways.length - activeCount})</span>
                </div>
                <p className="text-[12px] mt-0 mx-0 mb-3.5 text-[color:var(--c-muted)]">
                    A gateway is active if it forwarded an uplink in the last {activeMinutes} minutes. The map refreshes every {REFRESH_MS / 1000} seconds.
                    To place a gateway, click &quot;Set location&quot; and then click its position on the map.
                </p>

                {loadError && <p className="text-[13px] text-[color:var(--c-danger)] mt-0 mx-0 mb-3.5">{loadError}</p>}

                {placing && (
                    <div className="flex items-center gap-3 mb-3.5 py-2.5 px-3.5 rounded-[8px] bg-[color:var(--c-tint)] border border-[color:var(--c-border-strong)] text-[14px] text-[color:var(--c-accent)]">
                        <span className="flex-1">{saving ? 'Saving...' : <>Click the map to place <strong>{placing.name}</strong></>}</span>
                        <button type="button" className={`${smallBtn} bg-[#95a5a6]`} disabled={saving} onClick={() => setPlacingId(null)}>Cancel</button>
                    </div>
                )}

                <div className="flex flex-col min-[1180px]:flex-row gap-4">
                    <div className="flex-1 min-w-0 relative">
                        <div ref={mapEl} className={MAP_THEME} />
                        {loaded && gateways.length === 0 && !loadError && (
                            <div className="absolute top-3 left-14 max-w-[calc(100%_-_4.5rem)] z-[500] py-2 px-3 rounded-[8px] bg-[color:var(--c-surface)] text-[13px] text-[color:var(--c-text-2)] [box-shadow:0_2px_8px_rgba(0,0,0,0.2)]">No gateways yet - add one in the Gateway page</div>
                        )}
                        {loaded && gateways.length > 0 && located.length === 0 && (
                            <div className="absolute top-3 left-14 max-w-[calc(100%_-_4.5rem)] z-[500] py-2 px-3 rounded-[8px] bg-[color:var(--c-surface)] text-[13px] text-[color:var(--c-text-2)] [box-shadow:0_2px_8px_rgba(0,0,0,0.2)]">No gateway has a location yet - use &quot;Set location&quot;</div>
                        )}
                    </div>

                    <div className="w-full min-[1180px]:w-[320px] min-[1180px]:shrink-0 max-h-[40dvh] min-[1180px]:max-h-[62dvh] overflow-y-auto border border-[color:var(--c-border)] rounded-[8px]">
                        {gateways.length === 0 ? (
                            <p className="m-0 p-4 text-[14px] text-[color:var(--c-muted)] text-center">{loaded ? 'No gateways' : 'Loading...'}</p>
                        ) : gateways.map((g) => (
                            <div key={g.id} className={`p-3 border-b border-b-[color:var(--c-border)] ${placingId === g.id ? 'bg-[color:var(--c-tint)]' : ''}`}>
                                <div className="flex items-center gap-2">
                                    <span className={`w-2.5 h-2.5 shrink-0 rounded-[50%] ${g.status === 'active' ? 'bg-[#27ae60]' : 'bg-[#e74c3c]'}`} />
                                    <strong className="text-[14px] text-[color:var(--c-text)] overflow-hidden text-ellipsis whitespace-nowrap" title={g.name}>{g.name}</strong>
                                </div>
                                <div className="text-[12px] text-[color:var(--c-muted)] mt-1 break-all">{g.eui}</div>
                                <div className="text-[12px] text-[color:var(--c-text-2)] mt-0.5">Last seen: {seenText(g)}</div>
                                <div className="text-[12px] text-[color:var(--c-text-2)] mt-0.5">{hasLocation(g) ? <>Latitude: {fmtCoord(g.latitude)}<br />Longitude: {fmtCoord(g.longitude)}</> : 'No location'}</div>
                                <div className="flex gap-1.5 mt-2">
                                    {hasLocation(g) && <button type="button" className={`${smallBtn} bg-[color:var(--c-accent2)]`} onClick={() => showOnMap(g)}>Show</button>}
                                    <button type="button" className={`${smallBtn} bg-[color:var(--c-accent)]`} disabled={saving} onClick={() => setPlacingId(g.id)}>{hasLocation(g) ? 'Move' : 'Set location'}</button>
                                    {hasLocation(g) && <button type="button" className={`${smallBtn} bg-[#e74c3c]`} disabled={saving} onClick={() => clearLocation(g)}>Remove</button>}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
}
