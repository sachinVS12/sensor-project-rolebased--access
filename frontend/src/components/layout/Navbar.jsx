import ClockLocation from './ClockLocation';
import { navigate } from '../../hooks/useRoute';

// Navbar Component
// The left side shows where the user is as a trail (Dashboard > Settings): "Dashboard" is a link back to the dashboard,
// the last item is the open page. On the dashboard itself the trail is just "Dashboard". On phones the sidebar is a
// slide-in menu, opened with the round menu button on the left.
const Chevron = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 opacity-60">
        <polyline points="9 6 15 12 9 18" />
    </svg>
);

// a click opens the page inside the app; ctrl / cmd / shift / middle click keep the browser's own behaviour (new tab)
const openCrumb = (path) => (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(path);
};

export default function Navbar({ crumbs = [], user = null, displayName = '', isConnected, isCollapsed, isMobile = false, onMenuClick }) {

    return (
        <div className={`h-15 bg-[color:var(--c-header)] text-[color:var(--c-on-header)] right-0 flex items-center justify-between gap-2.5 fixed top-0 z-[1000] [transition:left_0.3s_ease] ${isMobile ? 'left-0' : (isCollapsed ? 'left-15' : 'left-[250px]')} ${isMobile ? 'py-0 px-3' : 'py-0 px-4 min-[1024px]:px-7.5'}`}>
            <div className="flex items-center gap-2.5 min-w-0">
                {isMobile && (
                    <button
                        type="button"
                        onClick={onMenuClick}
                        aria-label="Open menu"
                        title="Menu"
                        className="shrink-0 w-10 h-10 rounded-[10px] border-none bg-[color:rgba(255,255,255,0.12)] text-white cursor-pointer flex items-center justify-center p-0"
                    >
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                            <line x1="4" y1="7" x2="20" y2="7" />
                            <line x1="4" y1="12" x2="20" y2="12" />
                            <line x1="4" y1="17" x2="20" y2="17" />
                        </svg>
                    </button>
                )}
                <nav aria-label="Breadcrumb" className="min-w-0">
                    <ol className={`m-0 p-0 list-none flex items-center gap-1.5 min-w-0 ${isMobile ? 'text-[14px]' : 'text-[16px]'}`}>
                        {crumbs.map((c, i) => {
                            const last = i === crumbs.length - 1;
                            // between Dashboard and the open page: hidden on small phones, so the open page keeps its room
                            const middle = i > 0 && !last;
                            return (
                                <li key={`${c.label}-${i}`} className={`flex items-center gap-1.5 ${last ? 'min-w-0' : 'shrink-0'} ${middle ? 'max-[480px]:hidden' : ''}`}>
                                    {i > 0 && <Chevron />}
                                    {last ? (
                                        <h1 aria-current="page" title={c.label} className={`m-0 font-bold whitespace-nowrap overflow-hidden text-ellipsis min-w-0 ${isMobile ? 'text-[16px]' : 'text-[18px]'}`}>{c.label}</h1>
                                    ) : (
                                        <a
                                            href={c.path}
                                            onClick={openCrumb(c.path)}
                                            title={`Back to ${c.label}`}
                                            className="whitespace-nowrap font-medium no-underline text-[color:var(--c-on-header)] opacity-75 hover:opacity-100 hover:underline focus-visible:opacity-100 focus-visible:underline outline-none"
                                        >
                                            {c.label}
                                        </a>
                                    )}
                                </li>
                            );
                        })}
                    </ol>
                </nav>
            </div>
            <div className={`flex items-center shrink-0 ${isMobile ? 'gap-2' : 'gap-3 min-[1100px]:gap-5'}`}>
                <ClockLocation compact={isMobile} name={displayName || user?.username || ''} />
                {!isMobile && <span className="text-[14px] -mr-2.5 max-[1100px]:hidden">Status:</span>}
                <span
                    className={`rounded-[20px] text-[12px] font-bold whitespace-nowrap ${isMobile ? 'py-1 px-2.5' : 'py-[5px] px-[15px]'} ${isConnected ? 'bg-[#27ae60]' : 'bg-[#e74c3c]'}`}
                    title={isConnected ? 'Connected' : 'Disconnected'}
                    role="status"
                >
                    {isConnected ? '●' : '○'}<span className="max-[380px]:sr-only"> {isConnected ? 'Connected' : 'Disconnected'}</span>
                </span>
            </div>
        </div>
    );
}
