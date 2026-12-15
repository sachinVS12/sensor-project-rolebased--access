// Honeycomb layout of the Theme Customizer: rows of hexagons that alternate between n and n-1 tiles, the short rows centred,
// so every tile sits in the notch between two tiles of the row above.

// How many tiles fit in one row of the given width (at least 1)
export const honeycombColumns = (width, tileWidth, gap) => Math.max(1, Math.floor((width + gap) / (tileWidth + gap)));

// items -> rows: n, n-1, n, n-1, ... (a row never holds less than 1)
export function honeycombRows(items, n) {
    const rows = [];
    let i = 0;
    for (let r = 0; i < items.length; r += 1) {
        const capacity = r % 2 === 0 ? n : Math.max(1, n - 1);
        rows.push(items.slice(i, i + capacity));
        i += capacity;
    }
    return rows;
}
