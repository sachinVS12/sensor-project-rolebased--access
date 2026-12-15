// Responsive layout: one shared page container, breakpoints that agree between the CSS and the JS. Run: node test/layout.test.js
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pageClass, BREAKPOINTS } from '../src/utils/layout.js';

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const rel = (f) => path.relative(src, f).split(path.sep).join('/');

// the page container follows the sidebar (250 px / 60 px rail) and is flush left on phones
assert.ok(pageClass(false).includes('ml-[250px]') && !pageClass(false).includes(' ml-15'), 'expanded sidebar offset');
assert.ok(pageClass(true).includes('ml-15') && !pageClass(true).includes('ml-[250px]'), 'rail offset');
for (const c of [pageClass(false), pageClass(true)]) {
    assert.ok(c.includes(`max-[${BREAKPOINTS.phone}px]:ml-0`), 'phones: no left margin, the menu slides over the page');
    assert.ok(c.includes(`max-[${BREAKPOINTS.tablet}px]:p-5`) && c.includes('max-[480px]:p-3'), 'padding shrinks with the screen');
}

// no page keeps its own copy of the sidebar offset: they all use pageClass()
for (const f of walk(path.join(src, 'pages')).concat(path.join(src, 'App.jsx'))) {
    const text = fs.readFileSync(f, 'utf8');
    assert.ok(!/ml-\[250px\]/.test(text), `${rel(f)}: use pageClass() from utils/layout.js instead of its own ml-[250px]`);
}

// Tailwind's max-[Npx]: means "narrower than N px"; the JS queries must use the same limit (exactly 768 px is NOT a phone)
const hook = fs.readFileSync(path.join(src, 'hooks/useBreakpoint.js'), 'utf8');
assert.ok(/px - 0\.02/.test(hook), 'useBreakpoint: "below" limit, like Tailwind max-[]: variants');
assert.strictEqual(BREAKPOINTS.phone, 768);
assert.strictEqual(BREAKPOINTS.tablet, 1024);

// a wide table never clips: every min-w-[Npx] table sits in an overflow-x-auto box
for (const f of walk(src).filter((x) => x.endsWith('.jsx'))) {
    const text = fs.readFileSync(f, 'utf8');
    const tables = [...text.matchAll(/<table className="[^"]*min-w-\[\d+px\][^"]*"/g)];
    for (const t of tables) {
        const before = text.slice(Math.max(0, t.index - 700), t.index);
        assert.ok(/overflow-x-auto/.test(before), `${rel(f)}: a table with a min-width needs an overflow-x-auto wrapper`);
    }
}
console.log('layout: all checks passed');
