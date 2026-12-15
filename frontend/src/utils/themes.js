// Colour themes of the dashboard (Settings > Theme Customizer).
//
// A theme is a set of colour tokens. Every token becomes a CSS variable on <html> (token "text-2" -> --c-text-2) and the whole UI
// is styled with those variables (className="bg-[color:var(--c-surface)] text-[color:var(--c-text)]"), so switching a theme
// repaints every page, the login pages included. Status colours (green / red / orange buttons and badges) are the same in every theme.
//
// Tokens:
//   bg, surface, surface-2, tint     page background, cards / modals / sidebar, subtle fills (hover, inputs, zebra rows), selected / highlighted rows
//   border, border-strong            hairlines, input borders
//   text, text-2, muted              main text, secondary text, helper text and placeholders
//   accent, accent-hover, accent2    the theme colour (active menu item, main buttons, links), its hover colour, the second action colour
//   on-accent                        text on accent / accent2 buttons
//   header, header-line, on-header   top bar and table headings, the line under them, their text
//   danger, success, warning         red / green / orange text and tinted notices (an error message, "Saved", a warning); lighter in dark themes

export const TOKENS = ['bg', 'surface', 'surface-2', 'tint', 'border', 'border-strong', 'text', 'text-2', 'muted',
    'accent', 'accent-hover', 'accent2', 'on-accent', 'header', 'header-line', 'on-header', 'danger', 'success', 'warning'];

// other CSS variables of the theme system (not colours of a theme): the filter that darkens the map tiles of a dark theme
export const EXTRA_VARS = ['map-filter'];
const DARK_MAP_FILTER = 'invert(1) hue-rotate(180deg) brightness(0.92) contrast(0.9)';

export const THEME_STORAGE_KEY = 'sensors.theme';
export const DEFAULT_THEME_ID = 'default-light';

// preview = the card of the Theme Customizer: { bg, border, title, subtitle, swatches: [soft, accent, accent] }
export const THEMES = [
    {
        id: 'default-light', name: 'Default Light', description: 'Clean cool slate light UI', mode: 'light',
        preview: { bg: '#ffffff', border: '#e2e8f0', title: '#1e293b', subtitle: '#64748b', swatches: ['#f8fafc', '#cbd5e1', '#1e3a8a'] },
        vars: {
            bg: '#f4f6fa', surface: '#ffffff', 'surface-2': '#f1f5f9', tint: '#eaf3fe', border: '#e2e8f0', 'border-strong': '#cbd5e1',
            text: '#1f2937', 'text-2': '#475569', muted: '#64748b',
            accent: '#1e3a8a', 'accent-hover': '#0f2a5c', accent2: '#2b7bb9', 'on-accent': '#ffffff',
            header: '#34495e', 'header-line': '#2c3e50', 'on-header': '#ffffff',
            danger: '#b91c1c', success: '#1f6b2b', warning: '#b53a0b',
        },
    },
    {
        id: 'midnight-dark', name: 'Midnight Dark', description: 'Deep royal space-slate UI', mode: 'dark',
        preview: { bg: '#0f172a', border: '#0f172a', title: '#ffffff', subtitle: '#94a3b8', swatches: ['#0a0e17', '#3b82f6', '#3b82f6'] },
        vars: {
            bg: '#0a0f1d', surface: '#111a2e', 'surface-2': '#1a2540', tint: '#172a52', border: '#24324f', 'border-strong': '#3a4d75',
            text: '#e2e8f0', 'text-2': '#b4c0d4', muted: '#8a99b3',
            accent: '#2563eb', 'accent-hover': '#1d4ed8', accent2: '#3b82f6', 'on-accent': '#ffffff',
            header: '#16223d', 'header-line': '#24324f', 'on-header': '#e2e8f0',
            danger: '#f87171', success: '#4ade80', warning: '#fb923c',
        },
    },
    {
        id: 'forest-emerald', name: 'Forest Emerald', description: 'Eco-industrial dark green UI', mode: 'dark',
        preview: { bg: '#06190f', border: '#06190f', title: '#ffffff', subtitle: '#6ee7b7', swatches: ['#050f0a', '#10b981', '#10b981'] },
        vars: {
            bg: '#04110a', surface: '#0a1f14', 'surface-2': '#12301f', tint: '#0f3d27', border: '#1c3d2a', 'border-strong': '#2f6446',
            text: '#e6f7ee', 'text-2': '#a7d4bb', muted: '#78a68d',
            accent: '#10b981', 'accent-hover': '#34d399', accent2: '#10b981', 'on-accent': '#03140b',
            header: '#0d2a1b', 'header-line': '#1c3d2a', 'on-header': '#d1fae5',
            danger: '#f87171', success: '#4ade80', warning: '#fb923c',
        },
    },
    {
        id: 'oceanic-abyss', name: 'Oceanic Abyss', description: 'Clinical deep teal marine UI', mode: 'dark',
        preview: { bg: '#04141a', border: '#04141a', title: '#ffffff', subtitle: '#22d3ee', swatches: ['#050d10', '#06b6d4', '#06b6d4'] },
        vars: {
            bg: '#030d12', surface: '#08202a', 'surface-2': '#0d2f3c', tint: '#0c3a4a', border: '#134556', 'border-strong': '#21687f',
            text: '#e0f7fa', 'text-2': '#9fd6e0', muted: '#6eaab8',
            accent: '#06b6d4', 'accent-hover': '#22d3ee', accent2: '#06b6d4', 'on-accent': '#02161c',
            header: '#0a2b38', 'header-line': '#134556', 'on-header': '#cffafe',
            danger: '#f87171', success: '#4ade80', warning: '#fb923c',
        },
    },
    {
        id: 'sunset-velvet', name: 'Sunset Velvet', description: 'Rich dark violet evening UI', mode: 'dark',
        preview: { bg: '#16081f', border: '#16081f', title: '#ffffff', subtitle: '#c084fc', swatches: ['#0d050f', '#c084fc', '#c084fc'] },
        vars: {
            bg: '#0f0614', surface: '#1b0b26', 'surface-2': '#2a1239', tint: '#3a1a52', border: '#3d1f55', 'border-strong': '#5e3586',
            text: '#f3e8ff', 'text-2': '#d0b3ee', muted: '#a283c6',
            accent: '#c084fc', 'accent-hover': '#d8b4fe', accent2: '#c084fc', 'on-accent': '#1a0828',
            header: '#26103a', 'header-line': '#3d1f55', 'on-header': '#f3e8ff',
            danger: '#f87171', success: '#4ade80', warning: '#fb923c',
        },
    },
    {
        id: 'cyberpunk-neon', name: 'Cyberpunk Neon', description: 'High-contrast charcoal & gold UI', mode: 'dark',
        preview: { bg: '#1a1a1a', border: '#1a1a1a', title: '#ffffff', subtitle: '#fde047', swatches: ['#0f0f0f', '#fbbf24', '#fbbf24'] },
        vars: {
            bg: '#0f0f0f', surface: '#1c1c1c', 'surface-2': '#2a2a2a', tint: '#3a3210', border: '#3a3a3a', 'border-strong': '#5a5a5a',
            text: '#fafafa', 'text-2': '#d4d4d4', muted: '#a0a0a0',
            accent: '#fbbf24', 'accent-hover': '#fcd34d', accent2: '#fbbf24', 'on-accent': '#141100',
            header: '#242424', 'header-line': '#3a3a3a', 'on-header': '#fde047',
            danger: '#f87171', success: '#4ade80', warning: '#fb923c',
        },
    },
    {
        id: 'aqua-breeze', name: 'Aqua Breeze', description: 'Vibrant light cyan & mint UI', mode: 'light',
        preview: { bg: '#ecfeff', border: '#cffafe', title: '#134e4a', subtitle: '#0e7490', swatches: ['#cffafe', '#0e7490', '#0e7490'] },
        vars: {
            bg: '#ecfeff', surface: '#ffffff', 'surface-2': '#e0f7fa', tint: '#cffafe', border: '#bde8ee', 'border-strong': '#8ccfd9',
            text: '#134e4a', 'text-2': '#2f6f73', muted: '#547f83',
            accent: '#0e7490', 'accent-hover': '#155e75', accent2: '#0e7490', 'on-accent': '#ffffff',
            header: '#155e75', 'header-line': '#164e63', 'on-header': '#ffffff',
            danger: '#b91c1c', success: '#1f6b2b', warning: '#b53a0b',
        },
    },
    {
        id: 'lavender-blush', name: 'Lavender Blush', description: 'Soft light lavender & indigo UI', mode: 'light',
        preview: { bg: '#faf5ff', border: '#f3e8ff', title: '#3b0764', subtitle: '#7e22ce', swatches: ['#f3e8ff', '#7c3aed', '#7c3aed'] },
        vars: {
            bg: '#faf5ff', surface: '#ffffff', 'surface-2': '#f3e8ff', tint: '#ede9fe', border: '#e4d4f8', 'border-strong': '#c9a9ee',
            text: '#3b0764', 'text-2': '#6b3d94', muted: '#876aa8',
            accent: '#7c3aed', 'accent-hover': '#6d28d9', accent2: '#7c3aed', 'on-accent': '#ffffff',
            header: '#5b21b6', 'header-line': '#4c1d95', 'on-header': '#ffffff',
            danger: '#b91c1c', success: '#1f6b2b', warning: '#b53a0b',
        },
    },
    {
        id: 'solar-sand', name: 'Solar Sand', description: 'Warm low-strain day-sand UI', mode: 'light',
        preview: { bg: '#fffbeb', border: '#fdecc8', title: '#451a03', subtitle: '#b45309', swatches: ['#f8e8d0', '#d97706', '#d97706'] },
        vars: {
            bg: '#fefaf0', surface: '#fffdf7', 'surface-2': '#faf0dc', tint: '#fdebc8', border: '#eddcb8', 'border-strong': '#d3b57d',
            text: '#451a03', 'text-2': '#7c4a1d', muted: '#8f6a3f',
            accent: '#b45309', 'accent-hover': '#92400e', accent2: '#c2610c', 'on-accent': '#ffffff',
            header: '#92400e', 'header-line': '#78350f', 'on-header': '#fff7ed',
            danger: '#b91c1c', success: '#1f6b2b', warning: '#b53a0b',
        },
    },
    {
        id: 'nordic-snow', name: 'Nordic Snow', description: 'Crisp glacial sky-blue light UI', mode: 'light',
        preview: { bg: '#f0f9ff', border: '#e0f2fe', title: '#0c4a6e', subtitle: '#0284c7', swatches: ['#e0f2fe', '#0284c7', '#0284c7'] },
        vars: {
            bg: '#f0f9ff', surface: '#ffffff', 'surface-2': '#e6f3fc', tint: '#dbeefc', border: '#cfe3f2', 'border-strong': '#a9cbe3',
            text: '#0c4a6e', 'text-2': '#2f6286', muted: '#587f9b',
            accent: '#0369a1', 'accent-hover': '#075985', accent2: '#0284c7', 'on-accent': '#ffffff',
            header: '#075985', 'header-line': '#0c4a6e', 'on-header': '#ffffff',
            danger: '#b91c1c', success: '#1f6b2b', warning: '#b53a0b',
        },
    },
    {
        id: 'crimson-rust', name: 'Crimson Rust', description: 'Industrial dark burgundy UI', mode: 'dark',
        preview: { bg: '#1c0a0a', border: '#1c0a0a', title: '#ffffff', subtitle: '#fca5a5', swatches: ['#3b1219', '#dc2626', '#dc2626'] },
        vars: {
            bg: '#140707', surface: '#220d0e', 'surface-2': '#321416', tint: '#4a1a1c', border: '#4a2023', 'border-strong': '#74333a',
            text: '#fde8e8', 'text-2': '#e7b4b4', muted: '#b88585',
            accent: '#dc2626', 'accent-hover': '#ef4444', accent2: '#dc2626', 'on-accent': '#ffffff',
            header: '#2e1013', 'header-line': '#4a2023', 'on-header': '#fecaca',
            danger: '#f87171', success: '#4ade80', warning: '#fb923c',
        },
    },
    {
        id: 'monochrome-slate', name: 'Monochrome Slate', description: 'Pure high-contrast dark gray UI', mode: 'dark',
        preview: { bg: '#1a1a1a', border: '#1a1a1a', title: '#ffffff', subtitle: '#d4d4d4', swatches: ['#262626', '#f5f5f5', '#f5f5f5'] },
        vars: {
            bg: '#121212', surface: '#1c1c1c', 'surface-2': '#272727', tint: '#343434', border: '#333333', 'border-strong': '#5a5a5a',
            text: '#f5f5f5', 'text-2': '#d4d4d4', muted: '#a3a3a3',
            accent: '#f5f5f5', 'accent-hover': '#d4d4d4', accent2: '#e5e5e5', 'on-accent': '#111111',
            header: '#242424', 'header-line': '#3a3a3a', 'on-header': '#f5f5f5',
            danger: '#f87171', success: '#4ade80', warning: '#fb923c',
        },
    },
];

export const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES.find((t) => t.id === DEFAULT_THEME_ID);

export function getStoredThemeId() {
    try {
        const id = window.localStorage.getItem(THEME_STORAGE_KEY);
        return THEMES.some((t) => t.id === id) ? id : DEFAULT_THEME_ID;
    } catch {
        return DEFAULT_THEME_ID;   // storage blocked: the default theme
    }
}

// Paints the page with a theme (and remembers it when save is true)
export function applyTheme(id, { save = false } = {}) {
    const theme = themeById(id);
    const root = document.documentElement;
    for (const token of TOKENS) root.style.setProperty(`--c-${token}`, theme.vars[token]);
    root.style.setProperty('--c-map-filter', theme.mode === 'dark' ? DARK_MAP_FILTER : 'none');
    root.style.colorScheme = theme.mode;   // native scrollbars, date pickers and form controls follow the theme
    root.dataset.theme = theme.id;
    const bar = document.querySelector?.('meta[name="theme-color"]');   // colour of the phone's browser bar
    if (bar) bar.setAttribute('content', theme.vars.header);
    if (save) {
        try { window.localStorage.setItem(THEME_STORAGE_KEY, theme.id); } catch { /* storage blocked: the theme lasts until reload */ }
    }
    return theme.id;
}

// ── the theme of each user, kept on the server (GET / PUT /api/preferences) ──
// The browser copy above (localStorage) only paints the login pages and the first frame before the answer arrives;
// after signing in, the user's theme from the server wins, so it follows the user to every browser and device.

// the saved theme id of the signed-in user; null = none chosen yet; undefined = could not be read (do not overwrite anything then)
export async function fetchUserTheme() {
    try {
        const res = await fetch('/api/preferences');
        if (!res.ok) return undefined;
        const { theme } = await res.json();
        return THEMES.some((t) => t.id === theme) ? theme : null;
    } catch {
        return undefined;
    }
}

// remembers the theme of the signed-in user on the server; false when that failed
export async function saveUserTheme(id) {
    try {
        const res = await fetch('/api/preferences', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ theme: themeById(id).id }),
        });
        return res.ok;
    } catch {
        return false;
    }
}

// Called once a session is confirmed (page reload or fresh login): shows the user's own theme.
// A user who has not chosen one on the server yet keeps the theme this browser already shows, and it is saved for them.
export async function syncUserTheme() {
    const saved = await fetchUserTheme();
    if (saved) {
        applyTheme(saved, { save: true });
    } else if (saved === null) {
        const local = getStoredThemeId();
        if (local !== DEFAULT_THEME_ID) saveUserTheme(local);
    }
}
