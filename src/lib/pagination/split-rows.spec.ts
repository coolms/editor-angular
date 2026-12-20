import { describe, expect, it } from 'vitest';
import type { FlowBlock, FlowPageStart, FlowTable, PlacedRow } from '@coolms/document-engine';
import { positionInBlock, splitRowGaps } from './split-rows';

/** A paragraph of a cell: its content starts at `at`, one span per word. */
const block = (at: number, words: string[]): FlowBlock => {
    let next = at;
    return {
        at,
        spans: words.map((text) => { const span = { text, at: next }; next += text.length; return span; }),
    } as unknown as FlowBlock;
};
/** A placed line: where it sits on the page, its paragraph in the cell, its index there and its first character. */
const line = (yPx: number, paragraphIndex: number, lineIndex: number, startsAt: number) =>
    ({ yPx, heightPx: 20, paragraphIndex, lineIndex, line: { startsAt } });
const row = (rowIndex: number, yPx: number, cells: ReturnType<typeof line>[][], repeated = false): PlacedRow =>
    ({ yPx, heightPx: 0, blockIndex: 0, rowIndex, repeated, cells: cells.map((lines) => ({ lines, rows: [] })) }) as unknown as PlacedRow;

// One row of two cells: the left one has two paragraphs (positions 10 and 30), the right one a single paragraph at 50.
const table = {
    rows: [{ cells: [{ blocks: [block(10, ['one ', 'two ', 'three']), block(30, ['four'])] }, { blocks: [block(50, ['short'])] }] }],
} as unknown as FlowTable;
const start = { page: 1, blockIndex: 0, rowIndex: 0, textOffset: 0, at: null, insideBlock: false } as FlowPageStart;
const geometry = { pageHeightPx: 1000, marginTopPx: 40, marginBottomPx: 60, sheetGapPx: 24 };

describe('splitRowGaps', () => {
    it('draws a row split across a page with one gap in each cell, each reaching the next page\'s top margin', () => {
        // The left cell ends page 0 inside its first paragraph (its line 1 starts at character 4); the right cell fits.
        const pages = [
            { rows: [row(0, 800, [[line(860, 0, 0, 0), line(880, 0, 1, 4)], [line(860, 0, 0, 0)]])] },
            { rows: [row(0, 40, [[line(40, 0, 2, 8), line(60, 1, 0, 0)], []])] },
        ];
        const gaps = splitRowGaps({ pages, start, table, cellEnds: [40, 57], ...geometry });

        expect(gaps).not.toBeNull();
        // Left: inside the first paragraph at character 8 ("three"), from 900 to the text foot at 940, then the margins.
        expect(gaps![0]).toEqual({ pos: 18, heightPx: 40 + 60 + 24 + 40, page: 1, cell: { bodyPx: 40, footPx: 60, headPx: 40 } });
        // Right: all of it fits, so its gap is at the end of its content, from 880 down.
        expect(gaps![1]).toEqual({ pos: 57, heightPx: 60 + 60 + 24 + 40, page: 1, cell: { bodyPx: 60, footPx: 60, headPx: 40 } });
    });

    it('puts the gap before a paragraph when the new page starts with that paragraph\'s first line', () => {
        const pages = [
            { rows: [row(0, 800, [[line(860, 0, 0, 0)], [line(860, 0, 0, 0)]])] },
            { rows: [row(0, 40, [[line(40, 1, 0, 0)], []])] },
        ];
        const gaps = splitRowGaps({ pages, start, table, cellEnds: [40, 57], ...geometry });
        // The second paragraph's node begins one before its content.
        expect(gaps![0]!.pos).toBe(29);
    });

    it('is not a split when the new page opens with another row, or when the cells do not match', () => {
        const moved = [
            { rows: [row(0, 800, [[line(860, 0, 0, 0)], [line(860, 0, 0, 0)]])] },
            { rows: [row(1, 40, [[line(40, 0, 0, 0)], []])] },
        ];
        expect(splitRowGaps({ pages: moved, start: { ...start, rowIndex: 1 }, table, cellEnds: [40, 57], ...geometry })).toBeNull();

        const split = [
            { rows: [row(0, 800, [[line(860, 0, 0, 0)], [line(860, 0, 0, 0)]])] },
            { rows: [row(0, 40, [[line(40, 0, 1, 4)], []])] },
        ];
        expect(splitRowGaps({ pages: split, start, table, cellEnds: [40], ...geometry }), 'a cell end missing').toBeNull();
    });

    it('looks past a header drawn again at the top of the new page', () => {
        const pages = [
            { rows: [row(0, 800, [[line(860, 0, 0, 0)], [line(860, 0, 0, 0)]])] },
            { rows: [row(5, 40, [[], []], true), row(0, 80, [[line(80, 0, 1, 4)], []])] },
        ];
        expect(splitRowGaps({ pages, start, table, cellEnds: [40, 57], ...geometry })).not.toBeNull();
    });
});

describe('positionInBlock', () => {
    it('walks the spans, and answers the end for an offset past the last character', () => {
        const b = block(10, ['one ', 'two']);
        expect(positionInBlock(b, 0)).toBe(10);
        expect(positionInBlock(b, 5)).toBe(15);
        expect(positionInBlock(b, 7)).toBe(17);
    });
});
