import { alignPages } from './align-pages';
import {
    createPagination, gapHeightHost, lineBoxesFrom, pageContentTop, pageGapElement, paginationKey, repeatedHeaderElement, type PageGap,
} from './pagination-extension';
import type { FlowItem, Page, PlacedLine, PlacedRow } from '@coolms/document-engine';
import { loadPaginationEngine, resetPaginationEngine } from './engine';
import { Editor, Extension } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { tabWidthsFrom } from './tab-widths';
import { lineDropKey, lineDropPlugin } from './line-drops';

/**
 * `lineBoxesFrom` reads `isFlowTable` from the optional peer, which is fetched
 * rather than imported, so it has a precondition: the module must have
 * arrived. In the editor that is guaranteed -- `repaginate()` returns early
 * until it lands and is its only caller -- but a spec calls the function
 * directly.
 *
 * !! This is NOT what makes the file pass, and saying so would be the more
 * comfortable lie. Removing it leaves all 1219 specs green, measured: karma
 * bundles the suite, and `document-fonts.spec.ts` loads the engine as a side
 * effect of `loadFontManifest()` before anything here runs. It is here to make
 * the dependency explicit and independent of spec order, not to satisfy it.
 *
 * What actually distinguishes a working guard from a missing one is the pair
 * of cases at the end of `lineBoxesFrom`, which reset the module first.
 */
beforeAll(async () => {
    await loadPaginationEngine();
});

describe('alignPages', () => {
    const PITCH = 300;
    const MARGIN = 40;
    let editor: Editor;
    let drawnAnew: number;
    beforeEach(() => {
        editor = new Editor({
            extensions: [Document, Paragraph, Text, createPagination()], content: '<p>one</p><p>two</p><p>three</p><p>four</p>',
            onTransaction: ({ transaction }) => { if (transaction.getMeta(paginationKey) !== undefined) drawnAnew += 1; },
        });
        editor.view.dom.style.cssText = 'font: 16px/20px sans-serif; width: 400px';
        document.body.append(editor.view.dom);
        drawnAnew = 0;
    });
    afterEach(() => { editor.view.dom.remove(); editor.destroy(); });

    /** One layout pass: pages two to four begin at the paragraphs two to four, each pushed down so far. */
    const lay = (...heights: number[]): void => {
        const starts: number[] = [];
        editor.state.doc.forEach((_node, offset) => starts.push(offset));
        editor.view.dispatch(editor.state.tr.setMeta(paginationKey, heights.map((heightPx, i): PageGap => ({ pos: starts[i + 1], heightPx, page: i + 1 }))));
    };
    /** How far each page begins below the top margin it should begin at. */
    const off = (): number[] => {
        const zoom = editor.view.dom.getBoundingClientRect().width / editor.view.dom.offsetWidth;
        const top = editor.view.dom.getBoundingClientRect().top;
        return [...editor.view.dom.querySelectorAll('p')].slice(1)
            .map((p, i) => (p.getBoundingClientRect().top - top) / zoom - (i + 1) * PITCH - MARGIN);
    };
    const expectRight = (when: string): void => off().forEach((by, i) => expect(Math.abs(by), `${when}, page ${i + 2}: ${by}`).toBeLessThan(0.6));

    it('starts each page at its top margin, at every zoom, and rests then', () => {
        for (const zoom of ['1', '1.673', '0.5']) {
            editor.view.dom.style.transform = `scale(${zoom})`;
            lay(200, 250, 310);
            expect(Math.max(...off().map(Math.abs)), `the subject at ${zoom}: they begin elsewhere`).toBeGreaterThan(20);
            alignPages(editor.view, PITCH, MARGIN);
            expectRight(zoom);
            drawnAnew = 0;
            alignPages(editor.view, PITCH, MARGIN);
            expect(drawnAnew, `at ${zoom} nothing is drawn again`).toBe(0);
        }
    });

    it('corrects what the last of two layout passes drew, as when a file opens and its fonts arrive before the next frame', () => {
        const [first, second] = [[200, 250, 310], [230, 180, 330]];
        lay(...second);
        // The control: what the second pass drew needs these corrections, and written on the heights of the first they leave pages elsewhere.
        const by = off().map((page, i, pages) => (pages[i - 1] ?? 0) - page);
        lay(...first.map((height, i) => height + by[i]));
        expect(Math.max(...off().map(Math.abs)), 'the subject: the two passes differ').toBeGreaterThan(20);

        lay(...first);
        lay(...second);
        // Each pass has booked a frame: both run after the second one.
        alignPages(editor.view, PITCH, MARGIN);
        alignPages(editor.view, PITCH, MARGIN);
        expectRight('after both frames');
        expect((paginationKey.getState(editor.state) ?? []).map((gap) => gap.page), 'one gap for each page').toEqual([1, 2, 3]);
    });
});

describe('pageContentTop', () => {
    const drawn = (html: string): { gap: HTMLElement; top: (selector: string) => number } => {
        document.body.innerHTML = `<div class="ProseMirror" style="font: 16px/20px sans-serif">${html}</div>`;
        return {
            gap: document.querySelector<HTMLElement>('.cms-page-gap')!,
            top: (selector) => document.querySelector(selector)!.getBoundingClientRect().top,
        };
    };
    afterEach(() => { document.body.innerHTML = ''; });
    const GAP = '<div class="cms-page-gap" style="height: 100px"></div>';

    it('is the paragraph after the floating tables, its space before it counted', () => {
        const { gap, top } = drawn(`<p>Before</p>${GAP}<div data-floating style="float: left; height: 50px">Table</div>
            <p id="first" style="margin: 30px 0 0">First</p>`);
        expect(pageContentTop(gap)).toBe(top('#first'));
        expect(top('#first') - gap.getBoundingClientRect().bottom).toBe(30);
    });

    it('is right under a gap inside a paragraph or a table', () => {
        const inside = drawn(`<p>Before ${GAP}after</p><p style="margin-top: 30px">Next</p>`.replace(/div/g, 'span')
            .replace('height: 100px', 'display: block; height: 100px'));
        expect(pageContentTop(inside.gap)).toBe(inside.gap.getBoundingClientRect().bottom);
        const row = drawn('<table><tbody><tr class="cms-page-gap"><td style="height: 60px"></td></tr><tr><td>Row</td></tr></tbody></table>');
        expect(pageContentTop(row.gap)).toBe(row.gap.getBoundingClientRect().bottom);
    });
});

/**
 * Spec for what a page gap is DRAWN as.
 *
 * A gap between blocks is a block. A gap that opens a page inside a TABLE
 * cannot be: a block between two rows is discarded by the HTML parser, and a
 * block inside one CELL grows that cell alone -- which is what the canvas used
 * to do, one spacer per cell, leaving the row's box stretched from the foot of
 * one page to the head of the next with its borders drawn through the seam.
 */
describe('pageGapElement', () => {
    const gap = (extra: Partial<PageGap> = {}): PageGap =>
        ({ pos: 12, heightPx: 240, page: 2, ...extra });

    it('draws a gap between blocks as a block', () => {
        const element = pageGapElement(gap());

        expect(element.tagName).toBe('DIV');
        expect(element.style.height).toBe('240px');
    });

    it('draws a gap inside a table as a row spanning the grid', () => {
        const element = pageGapElement(gap({ columns: 3 }));

        expect(element.tagName).toBe('TR');
        expect(element.children.length).toBe(1);

        const cell = element.firstElementChild as HTMLTableCellElement;

        expect(cell.tagName).toBe('TD');
        // Short of the grid it would pin a column narrower than the table's own.
        expect(cell.colSpan).toBe(3);
        expect(cell.style.height).toBe('240px');
    });

    /**
     *  The correction pass writes a measured delta back into the gap's
     * height. A row is as tall as its CELLS, so a height written on the row
     * itself is a request the browser is free to ignore -- and the pages after
     * it would then never converge.
     */
    it('carries a row gap\'s height on the cell, and a block gap\'s on itself', () => {
        const row = pageGapElement(gap({ columns: 2 }));
        const block = pageGapElement(gap());

        expect(gapHeightHost(row)).toBe(row.firstElementChild as HTMLElement);
        expect(gapHeightHost(block)).toBe(block);
    });

    /** The correction pass finds a page's gaps by this, so it has to be there. */
    it('names the page it opens', () => {
        expect(pageGapElement(gap()).dataset['page']).toBe('2');
        expect(pageGapElement(gap({ columns: 2 })).dataset['page']).toBe('2');
    });
});

describe('repeatedHeaderElement', () => {
    const HEADER = '<tr data-repeat-header=""><th colwidth="300"><p>Item</p></th>'
        + '<th colwidth="300"><p>Amount</p></th></tr>';

    /**
     *  A row is only allowed in table content, and the element it is
     * parsed into decides whether it survives. Measured 2026-08-24:
     * `div.innerHTML` answers `<p>Item</p>` -- the row and its cells gone --
     * while a `<template>` parses table fragments as themselves. Build it in
     * the wrong one and the header the author is promised is a blank strip.
     */
    it('parses the row back with its cells', () => {
        const element = repeatedHeaderElement(HEADER);

        expect(element.tagName).toBe('TR');
        expect(element.children.length).toBe(2);
        expect(element.textContent).toBe('ItemAmount');
        expect(element.querySelectorAll('th').length).toBe(2);
    });

    /** The widths and the header marker travel with the markup, not beside it. */
    it('keeps what the row it copies was drawn with', () => {
        const element = repeatedHeaderElement(HEADER);

        expect(element.hasAttribute('data-repeat-header')).toBe(true);
        expect(element.querySelector('th')?.getAttribute('colwidth')).toBe('300');
    });

    it('marks the copy as a copy rather than a place to work', () => {
        const element = repeatedHeaderElement(HEADER);

        expect(element.classList.contains('cms-repeat-header')).toBe(true);
        expect(element.getAttribute('aria-hidden')).toBe('true');
    });
});

/**
 * The line box the ENGINE computed, turned into something a decoration can draw.
 *
 *  Why this is worth a spec of its own: the numbers are right in the engine
 * and the CSS is right on the page, and BETWEEN them sit two conversions that
 * are each easy to get silently wrong -- an index into the top-level flow items,
 * and a position that is one less than the one the flow carries.
 */
describe('lineBoxesFrom', () => {
    const line = (paragraphIndex: number, heightPx: number): PlacedLine =>
        ({ paragraphIndex, heightPx } as unknown as PlacedLine);

    const block = (at: number | undefined): FlowItem =>
        ({ spans: [], ...(undefined === at ? {} : { at }) } as FlowItem);

    it('reports the block POSITION, which is one before the flow item is at', () => {
        // A flow item's `at` is its CONTENT start; `nodeDOM()` takes the node.
        const boxes = lineBoxesFrom([block(1)], [{ lines: [line(0, 18.09)] }]);

        expect(boxes).toEqual([{ pos: 0, heightPx: 18.09 }]);
    });

    /**
     *  CSS has ONE line-height per block, so a paragraph whose lines differ
     * is drawn on its TALLEST -- the only choice that cannot make text overlap.
     */
    it('takes the tallest line of a block, across pages', () => {
        const boxes = lineBoxesFrom(
            [block(1)],
            [{ lines: [line(0, 18.09), line(0, 21.5)] }, { lines: [line(0, 19.0)] }],
        );

        expect(boxes).toEqual([{ pos: 0, heightPx: 21.5 }]);
    });

    it('leaves out the room above a line moved below two floats, which is drawn by itself', () => {
        const moved = { ...line(0, 98.09), dropPx: 80 } as PlacedLine;
        const [box] = lineBoxesFrom([block(1)], [{ lines: [moved, line(0, 18.09)] }]);

        expect(box?.heightPx).toBeCloseTo(18.09, 6);
    });

    it('takes the letters alone of a line that a picture makes taller, which it does by itself', () => {
        const pictured = { ...line(0, 418.09), textLinePx: 18.09 } as PlacedLine;
        const dropped = { ...line(1, 498.09), dropPx: 80, textLinePx: 18.09 } as PlacedLine;

        expect(lineBoxesFrom([block(1), block(9)], [{ lines: [pictured, line(0, 17), dropped] }]))
            .toEqual([{ pos: 0, heightPx: 18.09 }, { pos: 8, heightPx: 18.09 }]);
    });

    /**
     *  A table is ONE flow item and its cells' paragraphs are not among the
     * top-level ones, so nothing here can speak for them. Emitting a box for
     * the table itself would state a line height for a grid.
     */
    it('says nothing about a table', () => {
        const table = { rows: [], at: 1 } as unknown as FlowItem;

        expect(lineBoxesFrom([table], [{ lines: [line(0, 18.09)] }])).toEqual([]);
    });

    it('skips a block the flow gave no position', () => {
        expect(lineBoxesFrom([block(undefined)], [{ lines: [line(0, 18.09)] }])).toEqual([]);
    });

    it('skips a line index no flow item answers to', () => {
        expect(lineBoxesFrom([], [{ lines: [line(7, 18.09)] }])).toEqual([]);
    });

    /** A zero height would draw a collapsed line rather than no opinion. */
    it('skips a height of zero', () => {
        expect(lineBoxesFrom([block(1)], [{ lines: [line(0, 0)] }])).toEqual([]);
    });

    /**
     * !! The two states of the OPTIONAL peer, which nothing else here can see.
     *
     * `@coolms/document-engine` is fetched rather than imported, so
     * `lineBoxesFrom` reads `isFlowTable` from a module that may not have
     * arrived. Every case above runs with it loaded -- and would run with it
     * loaded even if this file did nothing to arrange that, because karma
     * bundles the specs together and `document-fonts.spec.ts` loads the engine
     * as a side effect of `loadFontManifest()`.
     *
     * That was measured, not assumed: removing this file's `beforeAll` left
     * all 1219 specs passing. So the suite could not tell the guard working
     * from the guard being absent, and these two cases are what make the
     * difference visible. The first fails if the guard is removed; the second
     * fails if it never lets go.
     */
    describe('and the engine it needs', () => {
        afterAll(async () => {
            // Leave it loaded. The memo is module-global and every other spec
            // in this bundle assumes it has arrived.
            await loadPaginationEngine();
        });

        it('yields nothing while the peer has not arrived', () => {
            resetPaginationEngine();

            expect(lineBoxesFrom([block(1)], [{ lines: [line(0, 18.09)] }])).toEqual([]);
        });

        it('yields boxes once it has', async () => {
            resetPaginationEngine();
            await loadPaginationEngine();

            expect(lineBoxesFrom([block(1)], [{ lines: [line(0, 18.09)] }]))
                .toEqual([{ pos: 0, heightPx: 18.09 }]);
        });
    });
});

/**
 * The paragraphs inside table CELLS.
 *
 *  Their line boxes live on `PlacedCell.lines`, indexed relative to the cell,
 * so reaching them means mapping a placed cell back to the source cell that
 * produced it -- and that mapping is by INDEX. Every case here is about whether
 * the index can be trusted, because assigning one paragraph's height to another
 * moves text where losing a box costs a fraction of a pixel.
 */
describe('lineBoxesFrom, inside a table', () => {
    const line = (paragraphIndex: number, heightPx: number): PlacedLine =>
        ({ paragraphIndex, heightPx } as unknown as PlacedLine);

    const block = (at: number): FlowItem => ({ spans: [], at } as FlowItem);

    const table = (...cellBlocks: FlowItem[][]): FlowItem =>
        ({ rows: [{ cells: cellBlocks.map((blocks) => ({ blocks })) }] } as unknown as FlowItem);

    const row = (cells: { lines: PlacedLine[] }[], extra: Partial<PlacedRow> = {}): PlacedRow =>
        ({ blockIndex: 0, rowIndex: 0, repeated: false, cells, ...extra } as unknown as PlacedRow);

    it('reaches a paragraph inside a cell', () => {
        const boxes = lineBoxesFrom(
            [table([block(5)])],
            [{ lines: [], rows: [row([{ lines: [line(0, 16.5)] }])] }],
        );

        expect(boxes).toEqual([{ pos: 4, heightPx: 16.5 }]);
        const pictured = { ...line(0, 316.5), textLinePx: 16.5 } as PlacedLine;
        expect(lineBoxesFrom([table([block(5)])], [{ lines: [], rows: [row([{ lines: [pictured] }])] }]), 'beside a picture').toEqual(boxes);
    });

    /** A floating table is no item of the flow: it rides with its paragraph, and its rows with the page's floats. */
    it('reaches the paragraphs of floating tables, each on its own page and in the order of the text', () => {
        const floating = (at: number): unknown => ({ table: table([block(at)]) });
        const paragraph = (at: number, ...floats: unknown[]): FlowItem => ({ spans: [], at, floats } as unknown as FlowItem);
        const placed = (heightPx: number): Page['floats'][number] => ({ rows: [row([{ lines: [line(0, heightPx)] }])] } as unknown as Page['floats'][number]);

        const boxes = lineBoxesFrom(
            [paragraph(40, floating(5), floating(15)), table([block(45)]), paragraph(70, floating(55))],
            [
                { lines: [], rows: [row([{ lines: [line(0, 20)] }], { blockIndex: 1 })], floats: [placed(16.5), placed(19.25)] },
                { lines: [], rows: [], floats: [placed(21)] },
            ],
        );

        expect(boxes).toEqual([
            { pos: 44, heightPx: 20 }, { pos: 4, heightPx: 16.5 }, { pos: 14, heightPx: 19.25 }, { pos: 54, heightPx: 21 },
        ]);
    });

    it('takes the tallest line of a cell paragraph', () => {
        const boxes = lineBoxesFrom(
            [table([block(5)])],
            [{ lines: [], rows: [row([{ lines: [line(0, 16.5), line(0, 19.25)] }])] }],
        );

        expect(boxes).toEqual([{ pos: 4, heightPx: 19.25 }]);
    });

    it('keeps each cell of a row on its own paragraphs', () => {
        const boxes = lineBoxesFrom(
            [table([block(5)], [block(9)])],
            [{ lines: [], rows: [row([
                { lines: [line(0, 16.5)] },
                { lines: [line(0, 21.0)] },
            ])] }],
        );

        expect(boxes).toEqual([{ pos: 4, heightPx: 16.5 }, { pos: 8, heightPx: 21.0 }]);
    });

    /**
     *  The guard the whole mapping rests on. A `w:vMerge` continuation puts a
     * cell in the placed row that no source cell answers to, and from there
     * every index is one out -- the SECOND cell's line height would land on the
     * FIRST cell's paragraph. Skipping the row loses a box; trusting the index
     * moves text.
     */
    it('skips a row the layout expanded past its source', () => {
        const boxes = lineBoxesFrom(
            [table([block(5)])],
            [{ lines: [], rows: [row([
                { lines: [line(0, 16.5)] },
                { lines: [line(0, 21.0)] },
            ])] }],
        );

        expect(boxes).toEqual([]);
    });

    /** A repeated header is the SAME source row drawn again, already covered. */
    it('says nothing twice for a repeated header row', () => {
        const boxes = lineBoxesFrom(
            [table([block(5)])],
            [{ lines: [], rows: [
                row([{ lines: [line(0, 16.5)] }]),
                row([{ lines: [line(0, 16.5)] }], { repeated: true }),
            ] }],
        );

        expect(boxes).toEqual([{ pos: 4, heightPx: 16.5 }]);
    });

    /** A table nested in a cell is not reached, and must not be guessed at. */
    it('says nothing about a table nested in a cell', () => {
        const nested = { rows: [], at: 5 } as unknown as FlowItem;
        const boxes = lineBoxesFrom(
            [table([nested])],
            [{ lines: [], rows: [row([{ lines: [line(0, 16.5)] }])] }],
        );

        expect(boxes).toEqual([]);
    });

    it('is unbothered by a page that carries no rows at all', () => {
        expect(lineBoxesFrom([block(1)], [{ lines: [line(0, 18.0)] }])).toEqual([
            { pos: 0, heightPx: 18.0 },
        ]);
    });
});

/** Only what tabWidthsFrom reads of a placed line: its paragraph and its pieces. */
const line = (paragraphIndex: number, pieces: { runIndex: number; text: string; widthPx: number; leader?: string }[]) =>
    ({ paragraphIndex, line: { pieces } }) as unknown as PlacedLine;

describe('tab widths', () => {
    it('finds each tab by its span and the characters of its run already placed, across lines and pages', () => {
        const items = [
            { spans: [{ text: 'ab\tcd', at: 1 }], at: 1 },
            { spans: [{ text: 'x', at: 10 }, { text: 'y\tz\tw', at: 11 }], at: 10 },
        ] as unknown as FlowItem[];
        const pages = [
            { lines: [line(0, [{ runIndex: 0, text: 'ab', widthPx: 14 }, { runIndex: 0, text: '\t', widthPx: 440 }])] },
            {
                lines: [
                    line(0, [{ runIndex: 0, text: 'cd', widthPx: 14 }]),
                    line(1, [
                        { runIndex: 0, text: 'x', widthPx: 7 },
                        { runIndex: 1, text: 'y', widthPx: 7 },
                        { runIndex: 1, text: '\t', widthPx: 30, leader: 'dot' },
                        { runIndex: 1, text: 'z', widthPx: 7 },
                    ]),
                    line(1, [{ runIndex: 1, text: '\t', widthPx: 48 }, { runIndex: 1, text: 'w', widthPx: 7 }]),
                ],
            },
        ];

        expect(tabWidthsFrom(items, pages)).toEqual([
            { pos: 3, widthPx: 440 },
            { pos: 12, widthPx: 30, leader: 'dot' },
            { pos: 14, widthPx: 48 },
        ]);
    });

    it('skips an item that is not a paragraph', () => {
        const items = [{ rows: [], at: 0 }] as unknown as FlowItem[];

        expect(tabWidthsFrom(items, [{ lines: [line(0, [{ runIndex: 0, text: '\t', widthPx: 48 }])] }])).toEqual([]);
    });
});

describe('a line moved below two floating tables', () => {
    let editor: Editor;
    const drops = () => Extension.create({ name: 'drops', addProseMirrorPlugins: () => [lineDropPlugin()] });
    const lay = (...at: { at: number; heightPx: number }[]): void => {
        editor.view.dispatch(editor.state.tr.setMeta(lineDropKey, at));
    };
    const drawn = (): HTMLElement[] => [...editor.view.dom.querySelectorAll<HTMLElement>('.cms-line-drop')];

    beforeEach(() => {
        editor = new Editor({ extensions: [Document, Paragraph, Text, drops()], content: '<p>one two</p><p>next</p>' });
        document.body.append(editor.view.dom);
    });
    afterEach(() => { editor.view.dom.remove(); editor.destroy(); });

    it('is drawn that much lower, with the text before it left where it was, and nothing of it is saved', () => {
        const topOf = (from: number): number => editor.view.coordsAtPos(from, 1).top;
        const [first, second] = [topOf(1), topOf(5)];
        lay({ at: 5, heightPx: 40 });
        const [room] = drawn();
        room!.style.display = 'block';
        expect(topOf(1)).toBeCloseTo(first, 0);
        // The line itself now starts below the room: the room, and the line that ends above it.
        expect(topOf(5) - second).toBeGreaterThanOrEqual(40);
        expect(editor.getHTML()).toBe('<p>one two</p><p>next</p>');
    });

    it('keeps its place through typing before it, and goes with the text it stood on', () => {
        lay({ at: 5, heightPx: 40 });
        editor.commands.insertContentAt(1, 'xx');
        expect(drawn()[0]?.nextSibling?.textContent).toBe('two');
        editor.commands.setContent('<p>a</p>');
        expect(() => lay({ at: 400, heightPx: 40 }, { at: 0, heightPx: 40 })).not.toThrow();
        expect(drawn(), 'nowhere in the text any more').toEqual([]);
    });

    it('is not drawn where the layout moved nothing', () => {
        lay({ at: 5, heightPx: 40 });
        lay();
        expect(drawn()).toEqual([]);
    });
});
