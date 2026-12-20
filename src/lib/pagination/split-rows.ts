import type { FlowBlock, FlowPageStart, FlowTable, PlacedRow } from '@coolms/document-engine';
import type { PageGap } from './pagination-extension';

/** What a page start that continues a split row needs to be drawn. */
export interface SplitRowInput {
    /** The engine's pages, for the rows on the page that ends and on the one that begins. */
    readonly pages: readonly { readonly rows: readonly PlacedRow[] }[];
    readonly start: FlowPageStart;
    /** The table the row belongs to, as it was handed to the engine. */
    readonly table: FlowTable;
    /** Per cell of the row, the position at the end of its content: where a cell that fits gets its gap. */
    readonly cellEnds: readonly number[];
    readonly pageHeightPx: number;
    readonly marginTopPx: number;
    readonly marginBottomPx: number;
    readonly sheetGapPx: number;
}

/**
 * The caller's position for a text offset within a block, through its spans: inline content the engine never sees (a
 * picture, a field chip) sits between spans and takes a position without taking any text. The same walk as the
 * engine's own, which it does not export.
 */
export function positionInBlock(block: FlowBlock, textOffset: number): number | null {
    let consumed = 0;
    for (const span of block.spans) {
        if (undefined === span.at) return null;
        if (textOffset < consumed + span.text.length) return span.at + (textOffset - consumed);
        consumed += span.text.length;
    }
    const last = block.spans.at(-1);
    if (undefined === last || undefined === last.at) return block.at ?? null;

    return last.at + last.text.length;
}

/**
 * The gaps that draw a row the engine split across a page: one in EACH cell, since a row cannot hold a block between
 * its halves. A cell whose text runs on gets its gap where its first line on the new page begins (before the paragraph
 * when that line is a paragraph's first, inside it otherwise); a cell that fits gets its gap at the end of its content.
 * Each gap reaches from where its cell's text ends on the page to the foot of that page's text area, then over the
 * bottom margin, the space between the sheets and the next page's top margin, so every cell's text on the new page
 * starts on the same line.
 *
 * Null when the page does not continue a split row, or when the row cannot be matched cell for cell (a merge the
 * layout expanded): the caller then opens the page before the row, as for a row that moves whole.
 */
export function splitRowGaps(input: SplitRowInput): PageGap[] | null {
    const { start, pages, table } = input;
    if (undefined === start.rowIndex) return null;
    const upper = pages[start.page - 1]?.rows.filter((row) => !row.repeated).at(-1);
    const lower = pages[start.page]?.rows.find((row) => !row.repeated);
    if (undefined === upper || undefined === lower) return null;
    if (upper.blockIndex !== start.blockIndex || upper.rowIndex !== start.rowIndex) return null;
    if (lower.blockIndex !== start.blockIndex || lower.rowIndex !== start.rowIndex) return null;

    const source = table.rows[start.rowIndex];
    const count = source?.cells.length ?? -1;
    if (undefined === source || upper.cells.length !== count || lower.cells.length !== count || input.cellEnds.length !== count) {
        return null;
    }

    const textFootPx = input.pageHeightPx - input.marginBottomPx;
    const gaps: PageGap[] = [];
    for (let index = 0; index < count; index++) {
        const above = upper.cells[index]!.lines.at(-1);
        const endsAtPx = undefined === above ? upper.yPx : above.yPx + above.heightPx;

        const first = lower.cells[index]!.lines[0];
        let pos: number | null;
        if (undefined === first) {
            pos = input.cellEnds[index]!;
        } else {
            const block = source.cells[index]?.blocks[first.paragraphIndex];
            if (undefined === block || !('spans' in block)) return null;
            pos = 0 === first.lineIndex
                ? (undefined === block.at ? null : block.at - 1)
                : positionInBlock(block, first.line.startsAt);
        }
        if (null === pos) return null;

        const bodyPx = Math.max(0, textFootPx - endsAtPx);
        gaps.push({
            pos,
            heightPx: bodyPx + input.marginBottomPx + input.sheetGapPx + input.marginTopPx,
            page: start.page,
            cell: { bodyPx, footPx: input.marginBottomPx, headPx: input.marginTopPx },
        });
    }

    return gaps;
}
