import { describe, expect, it } from 'vitest';
import type { FlowTable } from '@coolms/document-engine';
import { floatDrawing, floatPushPx, floatStyle, flowFloatOf, pageAnchoredDownPx, readTableFloat, textAnchoredDownPx, type FloatPage } from './table-float';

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

    it('never past the column: a table wider than the room left stays inside it', () => {
        expect(floatDrawing(readTableFloat('h:page x:12000 v:text')!, 300, PAGE).leftPx).toBe(398);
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

