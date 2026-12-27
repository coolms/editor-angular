import type { EditorView } from '@tiptap/pm/view';

import { atFullSize } from './measure-at-full-size';
import { gapHeightHost, pageContentTop, paginationKey } from './pagination-extension';

/**
 * Nudge each gap so the content after it starts exactly at its page's top margin.
 *
 * It ends a layout pass, before anything of it is painted, and corrects the gaps that are DRAWN, read from the editor.
 * Booked for the next frame with the gaps of its own pass, it put them back over those of a later one: a file that opens
 * is laid out once more when its fonts arrive, and every page after the first began too low, by as much as the two differed.
 *
 * Processed in document order and re-measured as it goes: changing one gap moves everything below it, so reading all the
 * positions up front would correct every later page against a layout that no longer exists.
 *
 * Gaps sharing a page are the cells of one table row and must all move by the SAME amount, or the row tears in half
 * across the seam.
 */
export function alignPages(view: EditorView, pitchPx: number, marginTopPx: number): void {
    const corrected = (paginationKey.getState(view.state) ?? []).map((gap) => ({ ...gap }));
    if (0 === corrected.length) return;

    // The pitch and the margin are the engine's numbers at full size, and so is a height that is written: measured on a
    // page drawn at 77% a gap came out too small and grew, and every page after the first slid down.
    const changed = atFullSize(view.dom, () => {
        let moved = false;
        for (const page of [...new Set(corrected.map((gap) => gap.page))].sort((a, b) => a - b)) {
            const elements = Array.from(view.dom.querySelectorAll<HTMLElement>('.cms-page-gap'))
                .filter((element) => element.dataset['page'] === String(page));
            if (0 === elements.length) continue;

            const actual = pageContentTop(elements[0]) - view.dom.getBoundingClientRect().top;
            const delta = page * pitchPx + marginTopPx - actual;

            // Sub-pixel drift is not worth a second render.
            if (Math.abs(delta) < 0.5) continue;

            for (const gap of corrected) {
                if (gap.page === page) gap.heightPx = Math.max(0, gap.heightPx + delta);
            }
            for (const element of elements) {
                // Apply now, so the NEXT page is measured against this correction rather than against the layout it replaced.
                const host = gapHeightHost(element);
                host.style.height = Math.max(0, parseFloat(host.style.height) + delta) + 'px';
            }
            moved = true;
        }
        return moved;
    });

    if (changed) view.dispatch(view.state.tr.setMeta(paginationKey, corrected).setMeta('addToHistory', false));
}
