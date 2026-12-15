// The last list a screen showed (applications, device profiles), kept while the page is open:
// a screen opens with it at once and swaps in the fresh list when that arrives.
//
// The server answers from its own cache when it can; then it marks the answer "X-Stale: 1" (memory, refreshing in the background)
// and fetchList asks again a moment later, so the screen ends on the up-to-date list without the user doing anything.
// After the user creates / edits / deletes something, call forgetList (or rememberList with the new list) so an old list is never shown.

const store = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const cachedList = (url) => store.get(url) || null;
export const rememberList = (url, rows) => { store.set(url, rows); };
export const forgetList = (url) => { store.delete(url); };

// GET url -> array. onData(rows) is called with every version of the list (once, or twice when the first was stale).
// Throws Error(message) when the server answers an error.
export async function fetchList(url, onData, { staleRetries = 2, staleDelayMs = 1500 } = {}) {
    const res = await fetch(url);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'Failed to load the list');
    const rows = Array.isArray(body) ? body : [];
    store.set(url, rows);
    onData(rows);
    if (res.headers.get('X-Stale') === '1' && staleRetries > 0) {
        await sleep(staleDelayMs);
        return fetchList(url, onData, { staleRetries: staleRetries - 1, staleDelayMs });
    }
    return rows;
}
