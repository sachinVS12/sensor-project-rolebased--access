import { useEffect, useRef, useState } from 'react';
import { THEMES, applyTheme, getStoredThemeId, saveUserTheme, themeById } from '../utils/themes';
import { toast } from '../utils/toast';
import { honeycombColumns, honeycombRows } from '../utils/honeycomb';
import AdminProfileTab from '../components/settings/AdminProfileTab';
import DatabaseBackupTab from '../components/settings/DatabaseBackupTab';
import TenantCredentialsTab from '../components/settings/TenantCredentialsTab';
import { pageClass } from '../utils/layout';

// Settings Page - tabs of settings: the Admin Profile, the Theme Customizer, the Database Backup and the Tenant Keys.
// A manager / user gets only two of them, for their own account: Profile and Theme Customizer (the other two are the admin's).
// each tab has an icon beside its name (drawn here, in the colour of the tab text)
const Icon = ({ children }) => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">{children}</svg>
);
const ProfileIcon = () => <Icon><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" /></Icon>;
const ThemeIcon = () => <Icon><path d="M12 22a10 10 0 1 1 10-10c0 2.8-2.2 4-4.5 4H15a2 2 0 0 0-1.4 3.4c.8.8.4 2.6-1.6 2.6z" /><circle cx="7.5" cy="11" r="1" /><circle cx="10.5" cy="6.8" r="1" /><circle cx="15.5" cy="7.5" r="1" /></Icon>;
const BackupIcon = () => <Icon><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5" /><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" /></Icon>;

const KeyIcon = () => <Icon><circle cx="7.5" cy="15.5" r="4.5" /><path d="m10.7 12.3 9.8-9.8" /><path d="m16 7 3 3" /><path d="m14 9 2 2" /></Icon>;

const TABS = [
    { key: 'profile', label: 'Admin Profile', Icon: ProfileIcon },
    { key: 'theme', label: 'Theme Customizer', Icon: ThemeIcon },
    { key: 'backup', label: 'Database Backup', Icon: BackupIcon, adminOnly: true },
    { key: 'tenants', label: 'Tenant Keys', Icon: KeyIcon, adminOnly: true },
];

const CheckCircle = () => (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
        <path d="m9 11 3 3L22 4" />
    </svg>
);

// The hexagon: pointy-top, drawn with clip-path (the clipped button is also only clickable inside the hexagon)
const HEX = '[clip-path:polygon(50%_0,100%_25%,100%_75%,50%_100%,0_75%,0_25%)]';

// One theme tile, drawn in the colours of its own theme (the colours reach the classes as CSS variables set once on the wrapper).
// The button is the ring (accent colour when selected) and the span inside it is the hexagon face.
function ThemeHex({ theme, selected, small, onSelect }) {
    const p = theme.preview;
    return (
        <div
            style={{ '--t-bg': p.bg, '--t-line': selected ? p.swatches[2] : p.border, '--t-title': p.title, '--t-s1': p.swatches[0], '--t-s2': p.swatches[1], '--t-s3': p.swatches[2] }}
            className={`relative shrink-0 pointer-events-none ${small ? 'w-[150px] h-[173px]' : 'w-[190px] h-[220px]'} [transition:transform_0.18s,_filter_0.18s] hover:-translate-y-1 hover:[filter:drop-shadow(0_10px_12px_rgba(0,_0,_0,_0.3))] focus-within:[filter:drop-shadow(0_0_7px_var(--c-accent))] ${selected ? 'z-[1] [filter:drop-shadow(0_6px_10px_rgba(0,_0,_0,_0.28))]' : ''}`}
        >
            <button
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={`${theme.name}: ${theme.description}`}
                title={`${theme.name} - ${theme.description}`}
                onClick={() => onSelect(theme.id)}
                className={`${HEX} pointer-events-auto absolute inset-0 w-full h-full p-0 border-none cursor-pointer outline-none bg-[color:var(--t-line)]`}
            >
                <span className={`${HEX} absolute ${selected ? 'inset-[5px]' : 'inset-[2px]'} bg-[color:var(--t-bg)]`} />
                <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-[19%] text-center">
                    <span className={`block font-extrabold uppercase tracking-[0.05em] leading-[1.2] text-[color:var(--t-title)] ${small ? 'text-[11px]' : 'text-[13px]'}`}>{theme.name}</span>
                    <span className="flex items-center gap-1.5" aria-hidden="true">
                        <span className="w-3.5 h-3.5 rounded-[50%] bg-[color:var(--t-s1)] border border-[color:rgba(100,_116,_139,_0.4)]" />
                        <span className="w-3.5 h-3.5 rounded-[50%] bg-[color:var(--t-s2)]" />
                        <span className="w-3.5 h-3.5 rounded-[50%] bg-[color:var(--t-s3)]" />
                    </span>
                </span>
                {selected && <span className={`absolute left-1/2 -translate-x-1/2 text-[color:var(--t-s3)] ${small ? 'top-[15%]' : 'top-[14%]'}`}><CheckCircle /></span>}
            </button>
        </div>
    );
}

export default function SettingsPage({ isCollapsed, user = null, role = 'admin' }) {
    const isAdmin = role === 'admin';
    // the tabs this person may open; the profile tab is called just "Profile" for a manager / user
    const tabs = TABS.filter((t) => isAdmin || !t.adminOnly).map((t) => (t.key === 'profile' && !isAdmin ? { ...t, label: 'Profile' } : t));
    const [tab, setTab] = useState(TABS[0].key);
    const [themeId, setThemeId] = useState(getStoredThemeId);
    const [width, setWidth] = useState(1000);   // width of the honeycomb area: decides how many hexagons fit in a row
    const comb = useRef(null);

    useEffect(() => {
        const el = comb.current;
        if (!el) return undefined;
        const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
        ro.observe(el);
        return () => ro.disconnect();
    }, [tab]);

    const small = width < 560;   // phones: smaller hexagons

    const choose = async (id) => {
        if (id === themeId) return;
        setThemeId(applyTheme(id, { save: true }));   // repaints the whole app at once (and keeps a copy in this browser for the login pages)
        toast.success(`${themeById(id).name} theme applied.`);
        // saved on the server for this user: the next login, on any browser, shows it again
        if (!(await saveUserTheme(id))) toast.warning('The theme could not be saved to your account. It stays in this browser only.');
    };

    return (
        <div className={pageClass(isCollapsed)}>
            <h2 className="mb-7.5">Settings</h2>

            <div className="bg-[color:var(--c-surface)] rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)] overflow-hidden">
                <div role="tablist" aria-label="Settings" className="flex gap-1 px-4 max-[480px]:px-2 border-b border-b-[color:var(--c-border)]">
                    {tabs.map((t) => (
                        <button
                            key={t.key}
                            type="button"
                            role="tab"
                            aria-selected={tab === t.key}
                            onClick={() => setTab(t.key)}
                            className={`inline-flex items-center justify-center gap-2 py-3.5 px-4 whitespace-nowrap -mb-px bg-transparent border-x-0 border-t-0 border-b-2 border-solid font-[inherit] text-[15px] cursor-pointer max-[480px]:flex-1 max-[480px]:min-w-0 max-[480px]:flex-col max-[480px]:gap-1 max-[480px]:px-1 max-[480px]:py-2.5 max-[480px]:whitespace-normal max-[480px]:text-center max-[480px]:leading-[1.2] max-[480px]:text-[12px] ${tab === t.key ? 'font-bold text-[color:var(--c-accent)] border-b-[color:var(--c-accent)]' : 'font-medium text-[color:var(--c-text-2)] border-b-transparent hover:text-[color:var(--c-text)]'}`}
                        >
                            <t.Icon />
                            {t.label}
                        </button>
                    ))}
                </div>

                {tab === 'profile' && (
                    <div className="p-6 max-[480px]:p-4" role="tabpanel" aria-label={isAdmin ? 'Admin Profile' : 'Profile'}>
                        <AdminProfileTab username={user?.username || ''} defaultName={isAdmin ? '' : (user?.name || '')} defaultEmail={isAdmin ? '' : (user?.username || '')} />
                    </div>
                )}

                {isAdmin && tab === 'backup' && (
                    <div className="p-6 max-[480px]:p-4" role="tabpanel" aria-label="Database Backup">
                        <DatabaseBackupTab />
                    </div>
                )}

                {isAdmin && tab === 'tenants' && (
                    <div className="p-6 max-[480px]:p-4" role="tabpanel" aria-label="Tenant Keys">
                        <TenantCredentialsTab />
                    </div>
                )}

                {tab === 'theme' && (
                    <div className="p-6 max-[480px]:p-3" role="tabpanel" aria-label="Theme Customizer">
                        <h3 className="mt-0 mx-0 mb-1.5 text-[color:var(--c-text-2)]">Theme Customizer</h3>
                        <p className="text-[13px] mt-0 mx-0 mb-6 text-[color:var(--c-muted)]">
                            Pick a theme. It is applied to every page at once and saved to your account, so you see it again each time you sign in, on any browser.
                        </p>
                        <div ref={comb} role="radiogroup" aria-label="Theme" className="flex flex-col items-center pt-2 pb-4">
                            {honeycombRows(THEMES, honeycombColumns(width, small ? 150 : 190, 8)).map((row, i) => (
                                <div key={row[0].id} className={`flex justify-center gap-2 ${i > 0 ? (small ? '-mt-[38px]' : '-mt-[47px]') : ''}`}>
                                    {row.map((t) => (
                                        <ThemeHex key={t.id} theme={t} selected={t.id === themeId} small={small} onSelect={choose} />
                                    ))}
                                </div>
                            ))}
                        </div>
                        <div className="mt-5 text-center" aria-live="polite">
                            <div className="text-[15px] font-bold uppercase tracking-[0.06em] text-[color:var(--c-text)]">{themeById(themeId).name}</div>
                            <div className="mt-1 text-[13px] text-[color:var(--c-muted)]">{themeById(themeId).description} - selected</div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
