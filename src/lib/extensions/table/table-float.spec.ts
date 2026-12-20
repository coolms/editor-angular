import { describe, expect, it } from 'vitest';
import type { FlowTable } from '@coolms/document-engine';
import { floatDrawing, floatStyle, flowFloatOf, readTableFloat, type FloatPage } from './table-float';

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
