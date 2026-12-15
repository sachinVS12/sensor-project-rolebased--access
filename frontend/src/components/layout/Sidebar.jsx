import { useState, useEffect } from 'react';
import { initialsOf } from '../../utils/profile';
import { ROLE_LABELS, canOpen } from '../../utils/routes';

// Sidebar Component - light sidebar with logo header, MENU label, line icons,
// a dark-blue pill for the active page and a round collapse button on the edge.

const SIDEBAR_ICONS = {
    // radio tower style mark used in the logo
    radio: (
        <>
            <circle cx="12" cy="12" r="2" />
            <path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49m11.31-2.82a10 10 0 0 1 0 14.14m-14.14 0a10 10 0 0 1 0-14.14" />
        </>
    ),
    home: (
        <>
            <path d="M3 10.5 12 3l9 7.5" />
            <path d="M5 9v12h14V9" />
            <path d="M10 21v-6h4v6" />
        </>
    ),
    gateway: (
        <>
            <rect x="16" y="16" width="6" height="6" rx="1" />
            <rect x="2" y="16" width="6" height="6" rx="1" />
            <rect x="9" y="2" width="6" height="6" rx="1" />
            <path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3" />
            <path d="M12 12V8" />
        </>
    ),
    location: (
        <>
            <path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0z" />
            <circle cx="12" cy="10" r="3" />
        </>
    ),
    device: (
        <>
            <rect x="3" y="3" width="18" height="18" rx="3" />
            <path d="M12 8v8" />
            <path d="M8 12h8" />
        </>
    ),
    profile: (
        <>
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <path d="M14 2v6h6" />
            <path d="M8 13h8" />
            <path d="M8 17h5" />
        </>
    ),
    network: (
        <>
            <circle cx="12" cy="5" r="2.5" />
            <circle cx="5" cy="19" r="2.5" />
            <circle cx="19" cy="19" r="2.5" />
            <path d="M12 7.5v4" />
            <path d="M12 11.5l-6 5.2" />
            <path d="M12 11.5l6 5.2" />
        </>
    ),
    company: (
        <>
            <path d="M3 21h18" />
            <path d="M5 21V7l8-4v18" />
            <path d="M19 21V11l-6-4" />
            <path d="M9 9v.01" />
            <path d="M9 12v.01" />
            <path d="M9 15v.01" />
            <path d="M9 18v.01" />
        </>
    ),
    manager: (
        <>
            <circle cx="9" cy="8" r="3.2" />
            <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
            <path d="M16 4.6a3.2 3.2 0 0 1 0 6.2" />
            <path d="M18 14.2a6.5 6.5 0 0 1 3.5 5.8" />
        </>
    ),
    user: (
        <>
            <circle cx="12" cy="8" r="3.5" />
            <path d="M5 20a7 7 0 0 1 14 0" />
        </>
    ),
    topology: (
        <>
            <rect x="3" y="3" width="8" height="8" rx="2" />
            <path d="M7 11v4a2 2 0 0 0 2 2h4" />
            <rect x="13" y="13" width="8" height="8" rx="2" />
        </>
    ),
    app: (
        <>
            <rect x="3" y="3" width="7" height="7" rx="1.5" />
            <rect x="14" y="3" width="7" height="7" rx="1.5" />
            <rect x="3" y="14" width="7" height="7" rx="1.5" />
            <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </>
    ),
    logout: (
        <>
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
        </>
    ),
    table: (
        <>
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <path d="M3 9h18" />
            <path d="M3 15h18" />
            <path d="M12 3v18" />
        </>
    ),
    chart: (
        <>
            <path d="M3 3v18h18" />
            <path d="m19 9-5 5-4-4-3 3" />
        </>
    ),
    downlink: (
        <>
            <circle cx="12" cy="12" r="10" />
            <path d="M12 8v8" />
            <path d="m8 12 4 4 4-4" />
        </>
    ),
    task: (
        <>
            <rect x="8" y="2" width="8" height="4" rx="1" />
            <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
            <path d="M12 11h4" />
            <path d="M12 16h4" />
            <path d="M8 11h.01" />
            <path d="M8 16h.01" />
        </>
    ),
    analysis: (
        <>
            <path d="M3 3v18h18" />
            <path d="M7 16v-4" />
            <path d="M12 16V8" />
            <path d="M17 16v-6" />
        </>
    ),
    settings: (
        <>
            <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
            <circle cx="12" cy="12" r="3" />
        </>
    ),
<<<<<<< HEAD
    meter: (
        <>
            <circle cx="12" cy="12" r="9.5" />
            <path d="M7.5 15.5a5.5 5.5 0 0 1 9 0" />
            <path d="M12 12.5l3-3.5" />
            <path d="M12 7.2v.01" />
            <path d="M8 9.2l.01.01" />
            <path d="M16 9.2l.01.01" />
        </>
    ),
=======
>>>>>>> origin/main
    left: <path d="m15 18-6-6 6-6" />,
    right: <path d="m9 18 6-6-6-6" />
};

function SidebarIcon({ name, size = 20 }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
            {SIDEBAR_ICONS[name]}
        </svg>
    );
}

// Tailwind classes of the sidebar footer (user card, Logout) and the name bubble of a collapsed sidebar.
const SCROLL = 'overflow-y-auto [overscroll-behavior:contain] [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden';   // the menu scrolls with the wheel / touch / keys, without a visible bar
const FOOTER = 'flex flex-col gap-2.5 pt-3 pb-4 border-t border-t-[color:var(--c-border)] [background:linear-gradient(180deg,_var(--c-surface)_0%,_var(--c-surface-2)_100%)]';
const USER = 'flex items-center gap-2.5 min-w-0 py-2.5 px-3 bg-[color:var(--c-surface-2)] border border-[color:var(--c-border)] rounded-[14px]';
const AVATAR = 'w-9 h-9 shrink-0 flex items-center justify-center rounded-[50%] text-[16px] font-bold text-[color:var(--c-on-accent)] [background:linear-gradient(135deg,_var(--c-accent),_var(--c-accent2))] [box-shadow:0_4px_10px_rgba(30,_58,_138,_0.28)]';
const USER_TEXT = 'flex flex-col min-w-0 leading-[1.25]';
const USER_NAME = 'text-[14px] text-[color:var(--c-text)] whitespace-nowrap overflow-hidden text-ellipsis';
const USER_STATE = "flex items-center gap-1.5 text-[11px] text-[color:var(--c-muted)] before:w-[7px] before:h-[7px] before:rounded-[50%] before:bg-[#22c55e] before:content-['']";
const LOGOUT = 'h-10.5 flex items-center justify-center gap-2.5 font-[inherit] text-[14px] font-bold text-[color:var(--c-danger)] bg-[color:color-mix(in_srgb,var(--c-danger)_14%,var(--c-surface))] border border-[color:color-mix(in_srgb,var(--c-danger)_35%,var(--c-surface))] rounded-[999px] cursor-pointer [transition:background-color_0.18s,_color_0.18s,_box-shadow_0.18s,_border-color_0.18s,_transform_0.05s] hover:text-white hover:bg-[#e74c3c] hover:border-[#e74c3c] hover:[box-shadow:0_8px_18px_rgba(231,_76,_60,_0.3)] active:[transform:translateY(1px)] focus-visible:[outline:3px_solid_rgba(231,_76,_60,_0.35)] focus-visible:[outline-offset:2px]';
const TOOLTIP = "fixed left-18 [transform:translateY(-50%)] py-[9px] px-4.5 rounded-[10px] bg-[color:var(--c-accent)] text-[color:var(--c-on-accent)] text-[14px] font-bold whitespace-nowrap [box-shadow:0_8px_20px_rgba(15,_23,_42,_0.25)] pointer-events-none z-[1200] animate-sidebar-tip-in before:absolute before:-left-[5px] before:top-[50%] before:w-3 before:h-3 before:bg-[color:var(--c-accent)] before:rounded-[2px] before:[transform:translateY(-50%)_rotate(45deg)] before:content-['']";

export default function Sidebar({ role = 'admin', currentPage, setCurrentPage, isCollapsed, setIsCollapsed, isMobile = false, isTablet = false, menuOpen = false, onClose, user = null, displayName = '', photo = '', onLogout }) {
    // on phones the sidebar is always full width and slides in over the page;
    // on tablets it is the icon rail, and when opened (isCollapsed false) it lies over the page with a dim backdrop
    const collapsed = isMobile ? false : isCollapsed;
    const tabletOpen = isTablet && !collapsed;
    // name bubble shown beside an icon while the sidebar is collapsed: { label, top }
    const [tip, setTip] = useState(null);
    const showTip = (e, label) => {
        if (!collapsed) return;
        const r = e.currentTarget.getBoundingClientRect();
        setTip({ label, top: r.top + r.height / 2 });
    };
    const hideTip = () => setTip(null);
    useEffect(() => { setTip(null); }, [collapsed]);   // expanding / collapsing never leaves an old bubble behind

    const allPages = [
        { key: 'dashboard', label: 'Dashboard', icon: 'home' },
        { key: 'network', label: 'Network', icon: 'network' },
        { key: 'company', label: 'Companies', icon: 'company' },
        { key: 'manager', label: 'Managers', icon: 'manager' },
        { key: 'user', label: 'Users', icon: 'user' },
        { key: 'topology', label: 'Topology', icon: 'topology' },
        { key: 'gateway', label: 'Gateway', icon: 'gateway' },
        { key: 'node-creation', label: 'Device Creation', icon: 'device' },
        { key: 'device-profile', label: 'Device Profile', icon: 'profile' },
        { key: 'application', label: 'Application', icon: 'app' },
        { key: 'tabular', label: 'Tabular View', icon: 'table' },
        { key: 'graph', label: 'Graph View', icon: 'chart' },
        { key: 'downlink', label: 'Downlink', icon: 'downlink' },
        { key: 'task', label: 'Task', icon: 'task' },
        { key: 'analysis', label: 'Analysis', icon: 'analysis' },
<<<<<<< HEAD
        { key: 'digital-meters', label: 'Digital Meters', icon: 'meter' },
=======
>>>>>>> origin/main
        { key: 'location', label: 'Location', icon: 'location' },
        { key: 'settings', label: 'Settings', icon: 'settings' }
    ];
    // the admin sees every page; a manager / user only Dashboard, Tabular View, Graph View and Settings (utils/routes.js ROLE_PAGES)
    const menu = allPages.filter(item => canOpen(role, item.key));

    // one menu button: layout by collapsed / expanded, colours by active (hover is the hover: variant)
    const itemClass = (key) => {
        const active = currentPage === key;
        return [
            'flex items-center gap-3.5 h-11.5 shrink-0 border-none rounded-[999px] cursor-pointer font-[inherit] text-[15px] text-left whitespace-nowrap [transition:background-color_0.2s,_color_0.2s]',   // shrink-0: keep the full height, on a low window the menu scrolls instead of squeezing the items
            collapsed ? 'justify-center w-10.5 my-0 mx-auto p-0' : 'justify-start w-full m-0 py-0 px-4.5',
            active
                ? 'font-bold text-[color:var(--c-on-accent)] bg-[color:var(--c-accent)] [box-shadow:0_6px_14px_rgba(30,_58,_138,_0.25)]'
                : 'font-medium text-[color:var(--c-text-2)] [box-shadow:none] bg-transparent hover:bg-[color:var(--c-surface-2)]'
        ].join(' ');
    };

    return (
        <>
        {((isMobile && menuOpen) || tabletOpen) && (
            <div onClick={onClose} aria-hidden="true" className="fixed inset-0 bg-[color:rgba(15,_23,_42,_0.45)] z-[1090]" />
        )}
        <div className={`${isMobile ? `h-dvh bg-[color:var(--c-surface)] border-r border-r-[color:var(--c-border)] fixed left-0 top-0 z-[1100] flex flex-col w-[250px] max-w-[85vw] [transition:transform_0.25s_ease] ${menuOpen ? '[transform:translateX(0)]' : '[transform:translateX(-100%)]'} ${menuOpen ? '[box-shadow:6px_0_28px_rgba(15,_23,_42,_0.3)]' : '[box-shadow:none]'}` : `h-dvh bg-[color:var(--c-surface)] border-r border-r-[color:var(--c-border)] ${tabletOpen ? '[box-shadow:6px_0_28px_rgba(15,_23,_42,_0.3)]' : '[box-shadow:2px_0_12px_rgba(15,_23,_42,_0.04)]'} fixed left-0 top-0 z-[1100] flex flex-col [transition:width_0.3s_ease] ${collapsed ? 'w-15' : 'w-[250px]'}`}`}>
            <div className={`flex items-center gap-3 border-b border-b-[color:var(--c-border)] ${collapsed ? 'justify-center' : 'justify-start'} ${collapsed ? 'pt-5 px-0 pb-4.5' : 'pt-5 px-4.5 pb-4.5'}`}>
                <div className="w-10.5 h-10.5 rounded-[12px] bg-[color:var(--c-accent)] text-[color:var(--c-on-accent)] flex items-center justify-center shrink-0 [box-shadow:0_6px_14px_rgba(30,_58,_138,_0.28)]">
                    <SidebarIcon name="radio" size={22} />
                </div>
                {!collapsed && (
                    <div className="leading-[1.2] whitespace-nowrap">
                        <div className="text-[19px] font-extrabold text-[color:var(--c-text)]">LoRaWAN</div>
                        <div className="text-[11px] font-medium tracking-[1.8px] text-[color:var(--c-muted)] mt-[3px]">DASHBOARD</div>
                    </div>
                )}
            </div>

            {!isMobile && (
                <button
                    type="button"
                    className="absolute -right-3.5 top-16 w-7 h-7 rounded-[50%] bg-[color:var(--c-surface)] border border-[color:var(--c-border)] [box-shadow:0_2px_6px_rgba(15,_23,_42,_0.12)] text-[color:var(--c-text)] cursor-pointer flex items-center justify-center p-0"
                    onClick={() => setIsCollapsed(!collapsed)}
                    title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                    aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                >
                    <SidebarIcon name={collapsed ? 'right' : 'left'} size={16} />
                </button>
            )}

            {collapsed
                ? <div className="h-4.5" />
                : <div className="pt-5.5 px-6 pb-2.5 text-[12px] font-bold tracking-[1.5px] text-[color:var(--c-muted)]">MENU</div>}

            <nav className={`${SCROLL} flex flex-col gap-1.5 flex-1 min-h-0 ${collapsed ? 'p-0' : 'pt-0 pr-2 pb-2 pl-3.5'}`} onScroll={hideTip}>
                {menu.map(item => (
                    <button
                        key={item.key}
                        type="button"
                        className={itemClass(item.key)}
                        onClick={() => setCurrentPage(item.key)}
                        onMouseEnter={(e) => showTip(e, item.label)}
                        onMouseLeave={hideTip}
                        onFocus={(e) => showTip(e, item.label)}
                        onBlur={hideTip}
                        title={collapsed ? undefined : item.label}
                        aria-label={item.label}
                    >
                        <SidebarIcon name={item.icon} />
                        {!collapsed && <span>{item.label}</span>}
                    </button>
                ))}
            </nav>

            {onLogout && (
                <div className={`${FOOTER} ${collapsed ? 'items-center px-0' : 'px-3.5'}`}>
                    {!collapsed && user && (
                        <div className={USER}>
                            <div className={`${AVATAR} overflow-hidden`} aria-hidden="true">
                                {photo ? <img src={photo} alt="" className="w-full h-full object-cover" /> : initialsOf(displayName || user.username).slice(0, 2)}
                            </div>
                            <div className={USER_TEXT}>
                                <strong className={USER_NAME} title={displayName || user.username}>{displayName || user.username}</strong>
                                <span className={USER_STATE}>{role === 'admin' ? 'Signed in' : `${ROLE_LABELS[role]} · Signed in`}</span>
                            </div>
                        </div>
                    )}
                    <button
                        type="button"
                        className={`${LOGOUT} ${collapsed ? 'w-10.5 p-0' : 'w-full py-0 px-4'}`}
                        onClick={onLogout}
                        onMouseEnter={(e) => showTip(e, 'Logout')}
                        onMouseLeave={hideTip}
                        onFocus={(e) => showTip(e, 'Logout')}
                        onBlur={hideTip}
                        title={collapsed ? undefined : 'Logout'}
                        aria-label="Logout"
                    >
                        <SidebarIcon name="logout" size={18} />
                        {!collapsed && <span>Logout</span>}
                    </button>
                </div>
            )}

            {collapsed && tip && (
                <div className={TOOLTIP} role="tooltip" style={{ top: tip.top }}>{tip.label}</div>
            )}
        </div>
        </>
    );
}
