/** What a person sees of the pages: the room they are scrolled in and where they lie in it, in pixels as they are drawn. */
export interface PagesSeen {
    readonly count: number;
    /** Where the first page begins, how tall a page is, and how far below its top the next one begins. */
    readonly firstPx: number;
    readonly pagePx: number;
    readonly pitchPx: number;
    /** How far the room is scrolled, how tall it is, and how tall is all that scrolls in it. */
    readonly scrolledPx: number;
    readonly roomPx: number;
    readonly allPx: number;
}

/**
 * The number of the page a person looks at: the one most is seen of, the first of those of which as much is seen. Scrolled
 * to the very end it is the last one, which a page seen whole above it would hide from the count otherwise.
 */
export function pageInView(seen: PagesSeen): number {
    const end = seen.scrolledPx + seen.roomPx;
    if (seen.scrolledPx > 0 && end >= seen.allPx - 1) return Math.max(1, seen.count);

    let page = 1;
    let most = 0;
    for (let i = 0; i < seen.count; i++) {
        const top = seen.firstPx + i * seen.pitchPx;
        const shown = Math.min(top + seen.pagePx, end) - Math.max(top, seen.scrolledPx);
        // A pixel more is rounding, not more of the page.
        if (shown <= most + 1) continue;
        most = shown;
        page = i + 1;
    }
    return page;
}
