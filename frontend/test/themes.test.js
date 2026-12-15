// Themes: every theme has every colour token, and the colours are readable. Run: node test/themes.test.js
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { THEMES, TOKENS, EXTRA_VARS, DEFAULT_THEME_ID, themeById, fetchUserTheme, saveUserTheme, syncUserTheme, getStoredThemeId, THEME_STORAGE_KEY } from '../src/utils/themes.js';

const HEX = /^#[0-9a-f]{6}$/;
const lum = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

assert.strictEqual(THEMES.length, 12);
assert.strictEqual(new Set(THEMES.map((t) => t.id)).size, THEMES.length, 'theme ids are unique');
assert.strictEqual(new Set(THEMES.map((t) => t.name)).size, THEMES.length, 'theme names are unique');
assert.strictEqual(THEMES[0].id, DEFAULT_THEME_ID);
assert.strictEqual(themeById('nope').id, DEFAULT_THEME_ID);

for (const t of THEMES) {
    assert.ok(['light', 'dark'].includes(t.mode), t.id);
    assert.deepStrictEqual(Object.keys(t.vars).sort(), [...TOKENS].sort(), `${t.id}: exactly the colour tokens`);
    for (const [k, v] of Object.entries(t.vars)) assert.match(v, HEX, `${t.id}.${k}`);
    for (const v of [t.preview.bg, t.preview.border, t.preview.title, t.preview.subtitle, ...t.preview.swatches]) assert.match(v, HEX, `${t.id} preview`);
    const v = t.vars;
    const need = (label, a, b, min) => assert.ok(contrast(a, b) >= min, `${t.id}: ${label} contrast ${contrast(a, b).toFixed(2)} < ${min}`);
    need('text on page', v.text, v.bg, 7);
    need('text on card', v.text, v.surface, 7);
    need('text on subtle fill', v.text, v['surface-2'], 4.5);
    need('text on selected row', v.text, v.tint, 4.5);
    need('secondary text on card', v['text-2'], v.surface, 4.5);
    need('muted text on card', v.muted, v.surface, 3.5);
    need('muted text on page', v.muted, v.bg, 3.5);
    need('text on accent button', v['on-accent'], v.accent, 4.5);
    need('text on accent2 button', v['on-accent'], v.accent2, 3.5);
    need('text on header', v['on-header'], v.header, 4.5);
    need('accent as text on card', v.accent, v.surface, 3);
    const tinted = (c) => { const m = (i) => Math.round(parseInt(c.slice(i, i + 2), 16) * 0.14 + parseInt(v.surface.slice(i, i + 2), 16) * 0.86).toString(16).padStart(2, '0'); return `#${m(1)}${m(3)}${m(5)}`; };
    for (const k of ['danger', 'success', 'warning']) {
        need(`${k} text on card`, v[k], v.surface, 4.5);
        need(`${k} text on its tinted notice`, v[k], tinted(v[k]), 4.5);
    }
    need('border visible on card', v.border, v.surface, 1.1);
    assert.strictEqual(lum(v.surface) < 0.2, t.mode === 'dark', `${t.id}: mode matches the card colour`);
}

// the default theme is also the fallback in tailwind.css (used until the theme is applied)
const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/styles/tailwind.css'), 'utf8');
for (const token of TOKENS) assert.ok(css.includes(`--c-${token}: ${themeById(DEFAULT_THEME_ID).vars[token]};`), `tailwind.css fallback --c-${token}`);

// the UI is painted with the tokens: no page may bring its own surface / text / border colours back, and every var(--c-*) must be a real token
const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = walk(src).filter((f) => /\.jsx?$/.test(f) && !f.endsWith(path.join('utils', 'themes.js')));
const FIXED = /(?<![\w-])bg-white(?![\w-])|(?:bg|border(?:-[trblxy])?|text)-\[(?:color:)?#(?:fff|ffffff|f8f9fa|f8fafc|f1f5f9|f5f5f5|333|555|666|777|888|999|1f2937|334155|475569|64748b|94a3b8|ecf0f1|eee|ddd|ccc|e5e7eb|eef1f6|cbd5e1|34495e|2c3e50|1e3a8a|3498db|c62828|d93025|2e7d32|e65100|b06000|fce8e6|fdecea|e8f5e9|e6f4ea|fff3e0|fff4e5|e3f2fd)\]/;
// a gradient / arbitrary background with a light hex followed by "_" slipped through the first conversion (it left the popup title bars and the sidebar footer white in dark themes)
const FIXED_BG_PROP = /\[(?:background|background-color):[^\]]*#(?:fff|ffffff|f8f9fa|f8fafc|f1f5f9|f5f5f5)(?![0-9a-fA-F])/;
const known = new Set([...TOKENS, ...EXTRA_VARS]);
for (const f of files) {
    const rel = path.relative(src, f).split(path.sep).join('/');
    const text = fs.readFileSync(f, 'utf8');
    text.split('\n').forEach((line, i) => {
        assert.ok(!FIXED_BG_PROP.test(line), `${rel}:${i + 1} has a fixed light background: use var(--c-surface) / var(--c-surface-2)`);
        assert.ok(!FIXED.test(line), `${rel}:${i + 1} uses a fixed colour: use a theme token (var(--c-...)), see utils/themes.js`);
    });
    for (const m of text.matchAll(/var\(--c-([a-z0-9-]+)\)/g)) assert.ok(known.has(m[1]), `${rel}: unknown colour token --c-${m[1]}`);
}


// the theme of each user is kept on the server: shown after login, saved on every change
{
    const local = new Map();
    const style = {}; const root = { style: { setProperty: (k, v) => { style[k] = v; } }, dataset: {} };
    globalThis.window = { localStorage: { getItem: (k) => (local.has(k) ? local.get(k) : null), setItem: (k, v) => local.set(k, v) } };
    globalThis.document = { documentElement: root };
    const calls = [];
    let server = { theme: null }; let status = 200;
    globalThis.fetch = async (url, opts = {}) => {
        calls.push({ url, method: opts.method || 'GET', body: opts.body });
        if (status === 0) throw new Error('offline');
        if (opts.method === 'PUT') { if (status === 200) server = { theme: JSON.parse(opts.body).theme }; return { ok: status === 200, json: async () => server }; }
        return { ok: status === 200, json: async () => server };
    };

    // another browser / after logging out and in again: the server's theme wins over this browser's copy
    local.set(THEME_STORAGE_KEY, 'solar-sand');
    server = { theme: 'midnight-dark' };
    await syncUserTheme();
    assert.strictEqual(root.dataset.theme, 'midnight-dark');
    assert.strictEqual(getStoredThemeId(), 'midnight-dark', 'the browser copy follows, so the login page of this browser matches');

    // saving sends the id, and reads back the same
    assert.strictEqual(await saveUserTheme('forest-emerald'), true);
    assert.deepStrictEqual(calls.at(-1), { url: '/api/preferences', method: 'PUT', body: JSON.stringify({ theme: 'forest-emerald' }) });
    assert.strictEqual(await fetchUserTheme(), 'forest-emerald');

    // an unknown id on the server (a theme removed later) counts as "none chosen"
    server = { theme: 'retired-theme' };
    assert.strictEqual(await fetchUserTheme(), null);

    // first login after the upgrade: the theme this browser already shows is saved for the user
    server = { theme: null }; local.set(THEME_STORAGE_KEY, 'nordic-snow'); calls.length = 0;
    await syncUserTheme();
    assert.strictEqual(calls.find((c) => c.method === 'PUT').body, JSON.stringify({ theme: 'nordic-snow' }));

    // the server cannot be reached / refuses: nothing is overwritten and nothing is repainted
    for (const bad of [500, 0]) {
        status = bad; calls.length = 0; local.set(THEME_STORAGE_KEY, 'solar-sand'); root.dataset.theme = 'solar-sand';
        assert.strictEqual(await fetchUserTheme(), undefined);
        await syncUserTheme();
        assert.ok(!calls.some((c) => c.method === 'PUT'), 'a failed read never overwrites the saved theme');
        assert.strictEqual(root.dataset.theme, 'solar-sand');
        assert.strictEqual(await saveUserTheme('midnight-dark'), false);
    }
    delete globalThis.window; delete globalThis.document; delete globalThis.fetch;
}

console.log('themes: all checks passed');
