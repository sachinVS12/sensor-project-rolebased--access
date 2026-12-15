// Responsive layout shared by every page. One place decides the sidebar offset and the page padding, so no page
// has its own copy of the numbers (and none can forget a breakpoint).
//
// Breakpoints (the same limits are used by hooks/useBreakpoint.js; max-[768px]: means "narrower than 768 px"):
//   phone    < 768 px    the sidebar is a slide-in menu, pages use the full width
//   tablet   < 1024 px   the sidebar is a 60 px icon rail (opening it lays it over the page, it never squeezes the page)
//   desktop  >= 1024 px  full sidebar; from 1920 px up the page stops at 1800 px and sits in the middle of the free area
export const BREAKPOINTS = { phone: 768, tablet: 1024 };

// Page container: the top bar is 60 px high (mt-15); the left margin follows the sidebar width (60 px rail / 250 px full)
// and is 0 on phones. The padding shrinks step by step: 30 / 20 / 16 / 12 px.
// min-w-0 lets the page shrink inside its parent, so a wide table scrolls inside its own box instead of widening the page.
export const pageClass = (isCollapsed) =>
    `mt-15 min-w-0 p-7.5 max-[1024px]:p-5 max-[768px]:ml-0 max-[768px]:p-4 max-[480px]:p-3 min-[1920px]:w-full min-[1920px]:max-w-[1800px] [transition:margin-left_0.3s_ease] ${isCollapsed ? 'ml-15' : 'ml-[250px]'}`;

// A white card. The padding follows the screen as well.
export const CARD = 'bg-[color:var(--c-surface)] rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)] min-w-0';

// Wrapper of a wide table: scrolls sideways when the table is wider than the screen, never clips it.
export const TABLE_SCROLL = 'overflow-x-auto [-webkit-overflow-scrolling:touch] [overscroll-behavior-x:contain]';
