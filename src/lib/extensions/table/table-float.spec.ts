import { describe, expect, it } from 'vitest';
import type { FlowTable } from '@coolms/document-engine';
import { Schema } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import type { DecorationSet } from '@tiptap/pm/view';
import { tableFloatPageKey, tableFloatPlugin } from './table-float-plugin';
import {
    floatDrawing, floatPushPx, floatStyle, flowFloatOf, pageAnchoredDownPx, readTableFloat, sharedRoom, textAnchoredDownPx,
    textBand, type FloatBox, type FloatOnPage, type FloatPage, type TextBand,
} from './table-float';

/** A4 at 96 px to the inch with half-inch margins, as the dessert file: 794 px wide, 48 px margins. */
const PAGE: FloatPage = { widthPx: 794, marginLeftPx: 48, marginRightPx: 48 };
const TABLE = { at: 1, columnWidthsPx: [300], rows: [] } as unknown as FlowTable;

describe('readTableFloat', () => {
    it('reads a placement by distance and by alignment, with the clear space and overlap', () => {
        expect(readTableFloat('h:page x:5887 v:text y:-3813 gap:180,180,0,0 overlap:never')).toEqual({
            h: 'page', v: 'text', x: 5887, xspec: null, y: -3813, yspec: null,
            gap: { left: 180, right: 180, top: 0, bottom: 0 }, overlapNever: true,
        });
        expect(readTableFloat('h:margin xspec:right v:text y:544')?.xspec).toBe('right');
        expect(readTableFloat('h:margin v:page y:1138')?.gap).toEqual({ left: 0, right: 0, top: 0, bottom: 0 });
    });

    it('reads nothing it does not know: the table is then drawn in the text', () => {
        for (const value of [null, '', 'h:column v:text', 'h:page', 'h:page v:text xspec:middle', 'h:page v:text gap:1,2', 'h:page v:text x:1e9', 'nonsense']) {
            expect(readTableFloat(value), String(value)).toBeNull();
        }
    });
});

describe('floatDrawing', () => {
    it('a table at the margin\'s left floats left; one placed past the middle floats right', () => {
        const left = readTableFloat('h:margin v:page y:1138')!;
        expect(floatDrawing(left, 300, PAGE)).toEqual({ side: 'left', leftPx: 0, downPx: 0 });
        // x 5887 twips from the page is 392.5 px, so 344.5 px into the 698 px column; its middle is past the column's.
        const right = readTableFloat('h:page x:5887 v:page y:1074')!;
        const drawn = floatDrawing(right, 300, PAGE);
        expect([drawn.side, drawn.downPx]).toEqual(['right', 0]);
        expect(drawn.leftPx).toBeCloseTo(344.47, 2);
    });

    it('an alignment wins over a distance, and a table placed from the text moves by its offset', () => {
        expect(floatDrawing(readTableFloat('h:margin xspec:right v:text y:544')!, 300, PAGE)).toEqual({ side: 'right', leftPx: 398, downPx: 544 / 15 });
        expect(floatDrawing(readTableFloat('h:margin xspec:center v:text')!, 300, PAGE).side).toBe('center');
        expect(floatDrawing(readTableFloat('h:page x:5924 v:text y:-3813')!, 300, PAGE).downPx).toBeCloseTo(-254.2, 1);
    });

    it('a distance is kept as the file gives it, into both margins, as far as the left edge of the paper', () => {
        const at = (float: string): number => floatDrawing(readTableFloat(float)!, 300, PAGE).leftPx;
        // The column is 698 px wide, 48 px into the paper: a table of 300 px that ends with it starts at 398.
        expect(at('h:page x:6750 v:text'), '4 px past the text, as in the file').toBe(402);
        expect(at('h:margin x:-300 v:text'), 'into the left margin').toBe(-20);
        expect(at('h:margin x:-2000 v:text'), 'no further than the paper').toBe(-48);
        expect(at('h:margin xspec:right v:text'), 'an alignment keeps to the text').toBe(398);
    });

    it('is drawn where it is counted, past the text too, and the words keep clear of it', () => {
        const host = document.createElement('div');
        document.body.append(host);
        for (const [float, leftPx] of [['h:page x:6750 v:text gap:180,180,0,0', 402], ['h:margin x:-300 v:text gap:180,180,0,0', -20]] as const) {
            const read = readTableFloat(float)!;
            host.innerHTML = `<div style="width: 698px; margin-left: 48px; font: 16px/20px sans-serif"><div data-table style="${floatStyle(read, 300, PAGE)}; height: 40px"></div>`
                + `<p style="margin: 0"><span>${'word '.repeat(60)}</span></p></div>`;
            const column = host.firstElementChild!.getBoundingClientRect(), table = host.querySelector('[data-table]')!.getBoundingClientRect();
            const line = host.querySelector('span')!.getClientRects()[0]!;
            expect(table.left - column.left, float).toBeCloseTo(leftPx, 1);
            if (leftPx > 0) expect(line.right, 'the words end before it').toBeLessThanOrEqual(table.left - 12 + 5);
            else expect(line.left - table.right, 'the words start after it').toBeCloseTo(12, 1);
        }
        host.remove();
    });
});

describe('floatStyle', () => {
    it('a CSS float at its side, the clear space on the text side, and its width', () => {
        const style = floatStyle(readTableFloat('h:page x:5887 v:text y:-3813 gap:180,180,0,90')!, 300, PAGE);
        expect(style).toContain('float: right');
        expect(style).toContain('width: 300px');
        expect(style).toContain('margin-left: 12px');
        expect(style).toContain('margin-bottom: 6px');
        expect(style).toContain('margin-top: -254.2px');
    });
});

describe('flowFloatOf', () => {
    it('tells the engine exactly where the table is drawn: from the column, down from its paragraph', () => {
        const float = flowFloatOf(readTableFloat('h:page x:5887 v:text y:-3813 gap:180,180,0,0')!, TABLE, 300, 120, PAGE);
        expect(float.horizontal.relativeTo).toBe('column');
        expect(float.horizontal.offsetPx).toBeCloseTo(344.47, 2);
        expect(float.vertical.relativeTo).toBe('paragraph');
        expect(float.vertical.offsetPx).toBeCloseTo(-254.2, 1);
        expect([float.widthPx, float.heightPx, float.marginLeftPx, float.marginRightPx]).toEqual([300, 120, 12, 12]);
        expect(float.table).toBe(TABLE);
    });
});

/**
 * A table placed from the page or the margin (the dessert file opens with two, vertAnchor page): the engine is told the
 * page or the margin as its base, and the browser draws it where the engine put it, down from its paragraph.
 */
describe('a table placed from the page or the margin', () => {
    const AT_PAGE = readTableFloat('h:margin x:0 v:page y:1138 gap:180,180,0,0')!;
    const AT_MARGIN = readTableFloat('h:margin x:0 v:margin y:300 gap:0,0,0,0')!;

    it('tells the engine the page or the margin as its base, with its own offset', () => {
        const page = flowFloatOf(AT_PAGE, TABLE, 300, 120, PAGE);
        expect(page.vertical.relativeTo).toBe('page');
        expect(page.vertical.offsetPx).toBeCloseTo(75.87, 2);
        const margin = flowFloatOf(AT_MARGIN, TABLE, 300, 120, PAGE);
        expect(margin.vertical.relativeTo).toBe('margin');
        expect(margin.vertical.offsetPx).toBe(20);
    });

    it('is drawn down from its paragraph by where the page puts it, up where its paragraph is lower', () => {
        // The paragraph's first line 48px down (a 48px margin, at the top of the page): 75.87 - 48 down.
        expect(pageAnchoredDownPx(AT_PAGE, 48, 48)).toBeCloseTo(27.87, 2);
        // Lower down the page, the table rises to its place.
        expect(pageAnchoredDownPx(AT_PAGE, 48, 400)).toBeCloseTo(-324.13, 2);
        expect(pageAnchoredDownPx(AT_MARGIN, 48, 48)).toBe(20);
    });

    it('draws at its paragraph until the page is laid out, then where the layout put it', () => {
        expect(floatDrawing(AT_PAGE, 300, PAGE).downPx).toBe(0);
        expect(floatDrawing(AT_PAGE, 300, PAGE, 27.87).downPx).toBe(27.87);
        expect(floatStyle(AT_PAGE, 300, PAGE, -324.13)).toContain('margin-top: -324.13px');
        // Pushed down, the text keeps out of the table only, not of the room above it.
        expect(floatStyle(AT_PAGE, 300, PAGE, 27.87)).toContain('shape-outside: inset(27.87px 0 0 0) margin-box');
        expect(floatStyle(AT_PAGE, 300, PAGE, -324.13)).not.toContain('shape-outside');
        // A table placed from the text keeps its own offset until the layout says otherwise (see textAnchoredDownPx).
        expect(floatDrawing(readTableFloat('h:margin x:0 v:text y:300')!, 300, PAGE).downPx).toBe(20);
        expect(floatDrawing(readTableFloat('h:margin x:0 v:text y:300')!, 300, PAGE, 99).downPx).toBe(99);
    });
});

/** A table lifted above its paragraph (the dessert file lifts ten): never past the top margin of its paragraph's page. */
describe('textAnchoredDownPx', () => {
    const LIFTED = readTableFloat('h:page x:5711 v:text y:-3373 gap:180,180,0,0')!;

    it('keeps its own lift where the page has room above its paragraph', () => {
        expect(textAnchoredDownPx(LIFTED, 48, 600)).toBeCloseTo(-224.87, 2);
    });

    it('stops at the top margin when its paragraph heads the page', () => {
        // The paragraph 60px down a page with a 48px margin: lifted 224.87px it would cross into the gap; it rises 12px.
        expect(textAnchoredDownPx(LIFTED, 48, 60)).toBe(-12);
        expect(textAnchoredDownPx(LIFTED, 48, 48)).toBe(0);
    });
});

/**
 * dessert.docx, page 1: its first table floats left from the top of the page down to 231px, and its fourth floats
 * left from the page at 311.6px (tblpY 4674), moved down from its paragraph (at 209px) by a top margin. Its margin box
 * starts at the paragraph, margin included, and there the third table (floating right) leaves 17px beside the first
 * table: CSS moved the box below the first table, to 231px, and drew the table 22px low (334px; Word and OnlyOffice
 * 312px). Measured in a real browser.
 */
describe('floatPushPx', () => {
    let column: HTMLElement;

    beforeEach(() => {
        column = document.createElement('div');
        column.style.cssText = 'width: 698px; font: 16px/20px sans-serif';
        document.body.appendChild(column);
    });
    afterEach(() => column.remove());

    const LEFT = readTableFloat('h:margin x:0 v:page y:0 gap:180,180,0,0')!;

    function draw(secondDownPx: number, behindAnother = true): { second: HTMLElement; anchor: HTMLElement } {
        const box = (style: string, heightPx: number): HTMLElement => {
            const element = document.createElement('div');
            element.setAttribute('data-floating', '');
            element.style.cssText = `${style}; height: ${heightPx}px`;
            return element;
        };
        const paragraph = (): HTMLElement => {
            const p = document.createElement('p');
            p.style.cssText = 'margin: 0; height: 20px';
            return p;
        };
        const first = box(floatStyle(LEFT, 308, PAGE, 0), 231);
        // The third table, floating right from the same paragraph: beside the first table it leaves 17px of the line.
        const right = box(floatStyle(readTableFloat('h:margin xspec:right v:text y:1090 gap:180,180,0,0')!, 349, PAGE, 72.67), 154);
        const second = box(floatStyle(LEFT, 316, PAGE, secondDownPx), 138);
        const anchor = paragraph();
        column.replaceChildren(...(behindAnother ? [first] : []), ...Array.from({ length: 10 }, paragraph), right, second, anchor, paragraph());
        return { second, anchor };
    }
    const top = (element: HTMLElement): number => element.getBoundingClientRect().top - column.getBoundingClientRect().top;

    it('is how far CSS drew a table below its margin, where earlier floats left its box no room', () => {
        const { second, anchor } = draw(102.6);
        expect(top(anchor)).toBe(200);
        expect(floatPushPx(second, 102.6)).toBeCloseTo(31, 0);
        expect(top(second)).toBeCloseTo(333.6, 0);
    });

    it('taken off the margin, puts the table where it belongs', () => {
        const pushed = floatPushPx(draw(102.6).second, 102.6);
        const { second } = draw(102.6 - pushed);
        expect(top(second)).toBeCloseTo(302.6, 1);
        expect(floatPushPx(second, 102.6)).toBeCloseTo(0, 1);
    });

    it('is nothing where the box has room beside the earlier floats, and nothing without a paragraph after it', () => {
        const { second } = draw(102.6, false);
        expect(floatPushPx(second, 102.6)).toBeCloseTo(0, 1);
        expect(top(second)).toBeCloseTo(302.6, 1);
        const alone = document.createElement('div');
        alone.setAttribute('data-floating', '');
        column.replaceChildren(alone);
        expect(floatPushPx(alone, 40)).toBe(0);
    });
});

/**
 * dessert.docx, page 3: two tables float right, the first down to four pixels below the paragraph of the second, which
 * the file lifts above that paragraph and over the first. As CSS floats they may not meet, so the second was drawn at
 * the left of the page, over other tables, and the heading between them went below both.
 */
describe('sharedRoom', () => {
    const at = (offset: number, paragraphPx: number, footPx: number, more: Partial<FloatOnPage> = {}): FloatOnPage =>
        ({ offset, page: 2, side: 'right', paragraphPx, topPx: paragraphPx, heightPx: footPx - paragraphPx, footPx, apart: false, ...more });

    it('ends the first box where the second begins, and gives the second the room of both', () => {
        expect(sharedRoom([at(5, 100, 168), at(9, 163, 273)])).toEqual({
            5: { belowPx: -6, fromParagraph: false, heightPx: 68 }, 9: { belowPx: 0, fromParagraph: true, heightPx: 110 },
        });
        expect(sharedRoom([at(5, 100, 300), at(9, 163, 200)]), 'the second is the shorter one').toEqual({
            5: { belowPx: -138, fromParagraph: false, heightPx: 200 }, 9: { belowPx: 100, fromParagraph: true, heightPx: 37 },
        });
    });

    it('leaves the text the room between two of them, where the first ends above the top of the second', () => {
        const second = at(9, 163, 273, { topPx: 200, heightPx: 73 });
        expect(sharedRoom([at(5, 100, 168), second])).toEqual({
            5: { belowPx: -6, fromParagraph: false, heightPx: 68 }, 9: { belowPx: 0, fromParagraph: false, aboveToPx: 5, heightPx: 73 },
        });
        expect(sharedRoom([at(5, 100, 200), second])[9], 'it reaches the top of the second').toEqual({ belowPx: 0, fromParagraph: true, heightPx: 73 });
        expect(sharedRoom([at(3, 100, 168), at(5, 100, 180), second])[9], 'the lower one of two').toMatchObject({ aboveToPx: 17 });
        expect(sharedRoom([at(3, 100, 168), at(5, 100, 220), second])[9], 'one of two reaches it').toMatchObject({ fromParagraph: true });
    });

    it('draws a heading in that room at the edge of the page, and the text beside each of the two', () => {
        for (const side of ['left', 'right'] as const) {
            const float = readTableFloat(`h:margin xspec:${side} v:text y:0 gap:180,180,0,0`)!;
            // The first ends 4px below the paragraph the second hangs from, and the second stands 64px below that paragraph.
            const boxes = sharedRoom([at(1, 0, 104, { side }), at(2, 100, 300, { side, topPx: 164, heightPx: 136 })]);
            const draw = (box: FloatBox): { heading: DOMRect[]; words: DOMRect[]; beside: DOMRect; first: DOMRect; second: DOMRect; page: DOMRect } => {
                document.body.innerHTML = `<div data-page style="width: 698px; font: 16px/20px monospace">
                    <div data-first style="${floatStyle(float, 338, PAGE, 0, boxes[1])}"></div>${'<p style="margin: 0">One</p>'.repeat(5)}
                    <div data-second style="${floatStyle(float, 338, PAGE, 64, box, { topPx: 5, footPx: 0 })}"><div style="height: 136px"></div></div>
                    <p style="margin: 0"><span data-beside>One</span></p><p style="margin: 0"><span data-heading>${'x'.repeat(60)}</span></p>
                    <p style="margin: 0">One</p><p style="margin: 0">One</p><p style="margin: 0"><span data-words>${'words '.repeat(60)}</span></p></div>`;
                const lines = (name: string): DOMRect[] => [...document.querySelector(`[data-${name}]`)!.getClientRects()];
                return {
                    heading: lines('heading'), words: lines('words'), beside: lines('beside')[0], first: lines('first')[0], second: lines('second')[0], page: lines('page')[0],
                };
            };

            const { heading, words, beside, first, second, page } = draw(boxes[2]);
            expect([second.top - page.top, second[side]], `${side}: the second where it was placed`).toEqual([164, page[side]]);
            expect([heading.length, heading[0].left, heading[0].top - page.top < 125], `${side}: the heading at the edge, in one line`).toEqual([1, page.left, true]);
            const clear = (line: DOMRect, table: DOMRect): boolean => (side === 'left' ? line.left >= table.right : line.right <= table.left);
            expect(clear(beside, first), `${side}: the line that begins beside the first`).toBe(true);
            const next = words.filter((line) => line.bottom > second.top + 1 && line.top < second.bottom - 1);
            expect(next.length, `${side}: lines beside the second`).toBeGreaterThanOrEqual(2);
            expect(next.every((line) => clear(line, second)), `${side}: clear of the second`).toBe(true);

            const held = draw({ belowPx: 0, fromParagraph: true, heightPx: 136 }).heading[0];
            expect(held.left > page.left || held.top - page.top > 125, `${side}: the subject: clear of the whole box it has no place there`).toBe(true);
        }
        document.body.innerHTML = '';
    });

    it('hands the room on through three of them, and takes no more from a box than it has', () => {
        expect(sharedRoom([at(1, 0, 300), at(2, 0, 100), at(3, 50, 80)])).toEqual({
            1: { belowPx: -300, fromParagraph: false, heightPx: 300 }, 2: { belowPx: -51, fromParagraph: true, heightPx: 100 },
            3: { belowPx: 220, fromParagraph: true, heightPx: 30 },
        });
    });

    it('leaves alone those that do not meet, on two sides or two pages, in the middle, or kept apart by the file', () => {
        const first = at(5, 100, 168);
        for (const second of [at(9, 168, 273), at(9, 163, 273, { side: 'left' }), at(9, 163, 273, { page: 3 }), at(9, 163, 273, { apart: true })]) {
            expect(sharedRoom([first, second]), JSON.stringify(second)).toEqual({});
        }
        expect(sharedRoom([at(5, 100, 168, { side: 'center' }), at(9, 163, 273, { side: 'center' })])).toEqual({});
        expect(sharedRoom([at(5, 100, 168, { apart: true }), at(9, 163, 273)])).toEqual({});
    });

    it('is what the page draws each table with', () => {
        const schema = new Schema({ nodes: {
            doc: { content: 'table+' }, text: {},
            table: { content: 'text*', attrs: { float: { default: null }, widthTwips: { default: 4500 } } },
        } });
        const float = 'h:margin xspec:right v:text y:300 gap:180,180,0,90';
        const doc = schema.node('doc', null, [schema.node('table', { float }), schema.node('table', { float })]);
        const plugin = tableFloatPlugin();
        const state = EditorState.create({ doc, plugins: [plugin] });
        const boxes = { 0: { belowPx: -6, fromParagraph: false, heightPx: 68 }, 2: { belowPx: 0, fromParagraph: true, heightPx: 110 } };
        const drawn = state.apply(state.tr.setMeta(tableFloatPageKey, { ...PAGE, boxes }));

        const styles = (plugin.props.decorations!.call(plugin, drawn) as DecorationSet).find()
            .map((table) => (table as unknown as { type: { attrs: { style: string } } }).type.attrs.style);
        expect(styles).toEqual([
            floatStyle(readTableFloat(float)!, 300, PAGE, undefined, boxes[0]), floatStyle(readTableFloat(float)!, 300, PAGE, undefined, boxes[2]),
        ]);
        expect(styles[0]).toContain('margin-bottom: 0px');
        expect(styles[1]).toContain('margin-bottom: 6px');
        expect(styles[0], 'text above it runs beside it').toContain('shape-outside');
        expect(styles[1]).not.toContain('shape-outside');
    });

    it('keeps them on one side where a browser draws the first table higher than it is counted, as it does zoomed', () => {
        const right = readTableFloat('h:margin xspec:right v:text y:-40 gap:180,180,0,0')!;
        const boxes = sharedRoom([at(1, 0, 100), at(2, 96, 153)]);
        const style = (offset: number, downPx: number): string => floatStyle(right, 338, PAGE, downPx, boxes[offset]);
        expect(style(1, 0)).toContain('height: 100px');
        expect(style(2, -2), 'the text keeps clear of the second as it is drawn').not.toContain('height');

        document.body.innerHTML = `<div style="width: 698px; font: 16px/24px monospace">
            <div data-table style="${style(1, 0)}"><div style="height: 101.4px"></div></div>${'<p style="margin: 0">One</p>'.repeat(4)}
            <div data-table style="${style(2, -2)}"><div style="height: 61.4px"></div></div><p style="margin: 0">${'words '.repeat(60)}</p></div>`;
        const [first, second] = [...document.querySelectorAll('[data-table]')].map((table) => table.getBoundingClientRect());
        expect([second.right, second.top - first.top]).toEqual([first.right, 94]);
        document.body.innerHTML = '';
    });

    it('draws the later one whole over the first, its upper line too', () => {
        const right = readTableFloat('h:margin xspec:right v:text y:-40 gap:180,180,0,0')!;
        const boxes = sharedRoom([at(1, 0, 100), at(2, 96, 153)]);
        // As the editor's tables: the line is the table's own, the cells in it are positioned.
        const table = (name: string, offset: number, downPx: number): string =>
            `<div style="${floatStyle(right, 338, PAGE, downPx, boxes[offset])}"><div data-${name} style="border: 2px solid; background: white"><div style="position: relative; height: 56px"></div></div></div>`;
        document.body.innerHTML = `<div style="width: 698px; font: 16px/24px monospace">${table('first', 1, 0).replace('56px', '96px')}
            ${'<p style="margin: 0">One</p>'.repeat(4)}${table('second', 2, -2)}<p style="margin: 0">words</p></div>`;
        const [first, second] = ['first', 'second'].map((name) => document.querySelector<HTMLElement>(`[data-${name}]`)!);
        const line = second.getBoundingClientRect();
        expect(line.top, 'the subject: they overlap').toBeLessThan(first.getBoundingClientRect().bottom);
        expect(document.elementFromPoint(line.left + 40, line.top + 1)).toBe(second);
        document.body.innerHTML = '';
    });

    it('draws both tables where the file places them, with the text clear of both', () => {
        const right = readTableFloat('h:margin xspec:right v:text y:0 gap:180,180,0,0')!;
        // Two paragraphs of 20 pixels between them; the second table is moved down past the foot of the first.
        const draw = (secondDownPx: number): Record<'first' | 'second' | 'text', DOMRect> => {
            const [firstPx, secondPx] = [100, 60];
            const boxes = sharedRoom([at(1, 0, firstPx), at(2, 40, 40 + secondDownPx + secondPx)]);
            document.body.innerHTML = `<div style="width: 698px; font: 16px/20px monospace">
                <div data-first style="${floatStyle(right, 338, PAGE, 0, boxes[1])}; height: ${firstPx}px"></div>
                <p style="margin: 0">One</p><p style="margin: 0">Two</p>
                <div data-second style="${floatStyle(right, 330, PAGE, secondDownPx, boxes[2])}; height: ${secondPx}px"></div>
                <p style="margin: 0"><span data-text>${'words '.repeat(60)}</span></p></div>`;
            const box = (name: string): DOMRect => document.querySelector(`[data-${name}]`)!.getBoundingClientRect();
            return { first: box('first'), second: box('second'), text: box('text') };
        };

        for (const downPx of [-20, 90]) {
            const { first, second, text } = draw(downPx);
            expect([second.right, second.top - first.top], `down ${downPx}`).toEqual([first.right, 40 + downPx]);
            expect(text.top - first.top, 'the text begins at its own place').toBeLessThan(45);
            const words = [...document.querySelector('[data-text]')!.getClientRects()].filter((line) => line.top < second.bottom - 1);
            expect(words.length, 'lines beside the table').toBeGreaterThanOrEqual(2);
            expect(Math.max(...words.map((line) => line.right)), 'no word under a table').toBeLessThanOrEqual(second.left);
        }
        document.body.innerHTML = '';
    });
});

/**
 * dessert.docx, page 1, in pixels down from the text area: its heading is a line 26.4 high with letters of 22.8, as wide as both
 * tables; the two floating tables begin at 23.6 and 27.9, a gap of 12.7 between them. Word keeps the heading over the tables.
 */
describe('textBand', () => {
    const line = (topPx: number, heightPx = 20, lettersPx = heightPx) => ({ topPx, lettersEndPx: topPx + lettersPx, endPx: topPx + heightPx });
    const HEADING = line(0, 26.4, 22.8);

    it('starts below a line whose letters end over the table, and at the table for one that ends well over it', () => {
        expect(textBand(23.6, 190, [HEADING, line(300)])?.topPx).toBeCloseTo(2.8 + 5, 6);
        expect(textBand(27.9, 190, [HEADING])?.topPx, 'less than a pixel of the screen over it').toBe(5);
        expect(textBand(60, 190, [HEADING])).toBeNull();
    });

    it('is the whole table for a line whose letters reach into it', () => {
        expect(textBand(22, 190, [HEADING])).toBeNull();
    });

    it('ends a little over the foot where a line starts at it, and nowhere else', () => {
        expect(textBand(60, 190, [line(190)])).toEqual({ topPx: 0, footPx: 5 });
        expect(textBand(60, 190, [line(180), line(200)])).toBeNull();
    });

    it('is counted from the top of the table, which may stand above its paragraph', () => {
        const float = readTableFloat('h:margin x:0 v:page y:0 gap:180,180,0,0')!;
        const style = (downPx: number, topPx: number, footPx = 0): string => floatStyle(float, 300, PAGE, downPx, undefined, { topPx, footPx });
        expect(style(40, 8)).toContain('inset(48px 0 0 0)');
        expect(style(-250, 8), 'the line stands 242 over the paragraph, whose own lines keep clear of the whole table').not.toContain('shape-outside');
        expect(style(-250, 8, 5)).toContain('inset(0px 0 5px 0)');
    });

    it('keeps the heading over the tables, and the line after them at their foot, at every zoom', () => {
        const left = readTableFloat('h:margin x:0 v:page y:0 gap:180,180,0,0')!;
        const right = readTableFloat('h:margin x:5350 v:page y:0 gap:180,180,0,0')!;
        // The second line of the text goes to the foot of the lower table, as the layout says it (a drop of 160).
        const lines = [HEADING, line(186.4)];
        const draw = (zoom: number, banded: boolean): { heading: DOMRect; next: DOMRect } => {
            const table = (float: typeof left, widthPx: number, topPx: number): string => {
                const band: TextBand | null = banded ? textBand(topPx, 186.4, lines) : null;
                const style = floatStyle(float, widthPx, PAGE, topPx, undefined, band ?? undefined);
                return `<div style="${style}; height: ${186.4 - topPx}px"></div>`;
            };
            // The right table leaves nothing beside it, so no line has any room but the gap.
            document.body.innerHTML = `<div style="width: 698px; zoom: ${zoom}; font: 16px/26.4px monospace">
                ${table(left, 320, 27.9)}${table(right, 341, 23.6)}
                <p style="margin: 0"><span data-heading>${'HEADING '.repeat(7)}</span></p>
                <p style="margin: 0"><span style="display: block; height: 160px"></span><span data-next>E F G</span></p></div>`;
            const top = document.body.firstElementChild!.getBoundingClientRect().top;
            const box = (name: string): DOMRect => {
                const { left: x, top: y, width, height } = document.querySelector(`[data-${name}]`)!.getBoundingClientRect();
                return new DOMRect(x / zoom, (y - top) / zoom, width / zoom, height / zoom);
            };
            return { heading: box('heading'), next: box('next') };
        };

        for (const zoom of [0.25, 0.33, 0.5, 1, 1.3]) {
            const { heading, next } = draw(zoom, true);
            expect(heading.top, `zoom ${zoom}: the heading in its own place`).toBeLessThan(8);
            expect(heading.width, 'on one line, across both tables').toBeGreaterThan(400);
            expect(heading.height).toBeLessThan(30);
            expect(Math.abs(next.top - 186.4), `zoom ${zoom}: the next line at the foot`).toBeLessThan(9);
        }
        const without = draw(1, false).heading;
        expect(without.top > 8 || without.height > 30, 'the subject: without it the heading leaves its place').toBe(true);
        document.body.innerHTML = '';
    });
});
