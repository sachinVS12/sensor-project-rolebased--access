// The UI is styled with Tailwind classes. An inline style="" is only for values that exist at run time
// (a colour that comes from data, a tooltip position, a column width). Run: node test/styles.test.js
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

// files that still have a run-time style (file -> how many style={...} it may have)
const RUNTIME = {
    'components/common/Modal.jsx': 1, 'components/common/ToastContainer.jsx': 2, 'components/common/ConfirmDialogHost.jsx': 1,
    'components/common/NotFoundPage.jsx': 1, 'components/layout/Sidebar.jsx': 1, 'components/payload/ChunkValuesGrid.jsx': 2,
    'components/charts/AccelAxesChart.jsx': 1, 'components/charts/PayloadSamplesChart.jsx': 1, 'components/charts/PayloadSamplesHistoryChart.jsx': 1,
<<<<<<< HEAD
    'pages/DashboardPage.jsx': 1, 'pages/TaskPage.jsx': 1, 'pages/AnalysisPage.jsx': 4, 'pages/GatewayPage.jsx': 1, 'pages/CompanyPage.jsx': 1, 'pages/DigitalMetersPage.jsx': 1, 'pages/DeviceProfilePage.jsx': 1, 'pages/NodeCreationPage.jsx': 1, 'pages/SettingsPage.jsx': 1,
=======
    'pages/DashboardPage.jsx': 1, 'pages/TaskPage.jsx': 1, 'pages/AnalysisPage.jsx': 4, 'pages/GatewayPage.jsx': 1, 'pages/CompanyPage.jsx': 1, 'pages/DeviceProfilePage.jsx': 1, 'pages/NodeCreationPage.jsx': 1, 'pages/SettingsPage.jsx': 1,
>>>>>>> origin/main
};
for (const f of walk(src).filter((f) => f.endsWith('.jsx'))) {
    const rel = path.relative(src, f).split(path.sep).join('/');
    const n = (fs.readFileSync(f, 'utf8').match(/\bstyle=\{/g) || []).length;
    assert.ok(n <= (RUNTIME[rel] || 0), `${rel}: ${n} inline style attribute(s), ${RUNTIME[rel] || 0} allowed. Use Tailwind classes (className="flex gap-2 ...") and keep style={{}} for run-time values only.`);
}

// tailwind.css is the only stylesheet: no component CSS (no class selectors), only the reset and the keyframes
const cssFiles = walk(src).filter((f) => f.endsWith('.css')).map((f) => path.relative(src, f).split(path.sep).join('/'));
assert.deepStrictEqual(cssFiles, ['styles/tailwind.css'], 'the only .css file is styles/tailwind.css; style components with Tailwind classes in the JSX');
const tw = fs.readFileSync(path.join(src, 'styles/tailwind.css'), 'utf8');
assert.ok(!/^\s*[.#][\w-]+[^{]*\{/m.test(tw.replace(/@keyframes[\s\S]*?\n    \}\n/g, '')), 'tailwind.css must not define class / id selectors: use utilities');
assert.ok(/@layer theme, base, components, utilities;/.test(tw) && /utilities\.css/.test(tw), 'tailwind.css sets the layer order and imports the utilities');
// every animate-* class used in the JSX has its --animate-* variable (and keyframes) in tailwind.css
const jsx = walk(src).filter((f) => /\.jsx?$/.test(f)).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
for (const m of new Set([...jsx.matchAll(/\banimate-([a-z-]+)/g)].map((x) => x[1]))) {
    assert.ok(tw.includes(`--animate-${m}:`), `animate-${m} is used but --animate-${m} is not defined in tailwind.css`);
}
// main.jsx loads the stylesheet
const main = fs.readFileSync(path.join(src, 'main.jsx'), 'utf8');
assert.ok(main.includes("styles/tailwind.css") && !main.includes('.css\';\nimport') || main.includes("styles/tailwind.css"), 'main.jsx imports styles/tailwind.css');
assert.ok(!/global\.css/.test(main), 'no global.css any more');
// the body styles live on <body> in index.html
const html = fs.readFileSync(path.join(src, '../index.html'), 'utf8');
assert.ok(html.includes('<body class="') && html.includes('bg-[color:var(--c-bg)]'), 'index.html <body> carries the page background / font classes');
console.log('styles: all checks passed');
