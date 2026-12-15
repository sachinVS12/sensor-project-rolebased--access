import { useEffect, useState } from 'react';

// Pages of a list: "Showing 11-20 of 34", Rows per page (5 / 10 / 25 / 50) and Prev / 1 ... 5 6 7 ... 12 / Next.
//   const paging = usePaging(rows);   ->  paging.rows are the rows of the current page (draw those)
//   <ListPager paging={paging} total={rows.length} suffix="in ChirpStack" filteredFrom={all.length} />
// The page is always kept inside the range, so deleting the last row of the last page (or a search that matches less) never shows an empty page.
// Call paging.setPage(1) when the search text changes.

const PAGE_SIZES = [5, 10, 25, 50];

export function usePaging(items, initialSize = 10) {
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(initialSize);
    const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
    const current = Math.min(page, pageCount);
    const first = (current - 1) * pageSize;
    useEffect(() => { if (page > pageCount) setPage(pageCount); }, [page, pageCount]);
    return { rows: items.slice(first, first + pageSize), first, current, pageCount, pageSize, setPage, setPageSize };
}

// the page buttons: always the first, the last and the pages around the current one, "..." for a gap (1 ... 4 5 6 ... 12)
export function pageItems(current, count) {
    const keep = new Set([1, count, current - 1, current, current + 1]);
    if (current <= 3) { keep.add(2); keep.add(3); }
    if (current >= count - 2) { keep.add(count - 1); keep.add(count - 2); }
    const pages = [...keep].filter((n) => n >= 1 && n <= count).sort((a, b) => a - b);
    const out = [];
    pages.forEach((n, i) => {
        if (i && n - pages[i - 1] > 1) out.push(n - pages[i - 1] === 2 ? n - 1 : '...');   // a gap of one page shows that page, not "..."
        out.push(n);
    });
    return out;
}

const BTN = 'min-w-8 h-8 py-0 px-2 text-[13px] font-semibold font-[inherit] text-[color:var(--c-text-2)] bg-[color:var(--c-surface)] border border-[color:var(--c-border-strong)] rounded-[6px] cursor-pointer hover:bg-[color:var(--c-surface-2)] disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-[color:var(--c-surface)]';
const BTN_ON = 'text-[color:var(--c-on-accent)] bg-[color:var(--c-accent)] border-[color:var(--c-accent)] hover:bg-[color:var(--c-accent-hover)]';

export default function ListPager({ paging, total, suffix = '', filteredFrom = total }) {
    const { rows, first, current, pageCount, pageSize, setPage, setPageSize } = paging;
    return (
        <div className="flex items-center justify-between gap-3 flex-wrap mt-3">
            <div className="flex items-center gap-3 flex-wrap text-[12px] text-[color:var(--c-muted)]">
                <span aria-live="polite">
                    {total === 0 ? '0 applications' : `Showing ${first + 1}-${first + rows.length} of ${total}`}
                    {total !== filteredFrom ? ` (filtered from ${filteredFrom})` : (suffix ? ` ${suffix}` : '')}
                </span>
                <label className="inline-flex items-center gap-1.5">
                    Rows per page
                    <select
                        className="h-8 py-0 px-1.5 border border-[color:var(--c-border-strong)] rounded-[6px] text-[13px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface)] cursor-pointer"
                        value={pageSize}
                        onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
                    >
                        {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                </label>
            </div>
            {pageCount > 1 && (
                <nav className="flex items-center gap-1" aria-label="Pagination">
                    <button type="button" className={BTN} onClick={() => setPage(current - 1)} disabled={current === 1} aria-label="Previous page">Prev</button>
                    {pageItems(current, pageCount).map((n, i) => (
                        n === '...'
                            ? <span key={`gap-${i}`} className="px-1 text-[13px] text-[color:var(--c-muted)]" aria-hidden="true">...</span>
                            : <button key={n} type="button" className={`${BTN} ${n === current ? BTN_ON : ''}`} onClick={() => setPage(n)} aria-label={`Page ${n}`} aria-current={n === current ? 'page' : undefined}>{n}</button>
                    ))}
                    <button type="button" className={BTN} onClick={() => setPage(current + 1)} disabled={current === pageCount} aria-label="Next page">Next</button>
                </nav>
            )}
        </div>
    );
}
