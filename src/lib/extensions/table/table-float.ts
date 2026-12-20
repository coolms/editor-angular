import type { FlowFloatingTable, FlowTable } from '@coolms/document-engine';

/** A floating table's placement from a Word file (`w:tblpPr`), as the server writes it: for drawing alone, never saved. */
export const TABLE_FLOAT_ATTRIBUTE = 'data-float';

/** Twips in a CSS pixel: 1440 to the inch, 96 pixels to the inch. */
const TWIPS_PER_PX = 15;

/** Where a floating table sits, as its file says: from what (h, v), how far (x, y) or aligned how (xspec, yspec). */
export interface TableFloat {
    readonly h: 'margin' | 'page' | 'text';
    readonly v: 'margin' | 'page' | 'text';
    readonly x: number | null;
    readonly xspec: string | null;
    readonly y: number | null;
    readonly yspec: string | null;
    /** The clear space text keeps from it, in twips. */
    readonly gap: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };
    /** `overlap:never`: two floating tables keep apart. */
    readonly overlapNever: boolean;
}

/** The page as the editor lays it out, in CSS pixels. */
export interface FloatPage {
    readonly widthPx: number;
    readonly marginLeftPx: number;
    readonly marginRightPx: number;
}

const ANCHORS = new Set(['margin', 'page', 'text']);
const XSPECS = new Set(['left', 'center', 'right', 'inside', 'outside']);
const YSPECS = new Set(['top', 'center', 'bottom', 'inside', 'outside', 'inline']);

/**
 * A placement read from its attribute: `h:page x:5887 v:text y:-3813 gap:180,180,0,0 overlap:never`, with `xspec:` or
 * `yspec:` in place of a distance. Null for anything else: a value this does not read draws the table in the text.
 */
export function readTableFloat(value: unknown): TableFloat | null {
    if (typeof value !== 'string' || value.trim() === '') return null;
    const said = new Map<string, string>();
    for (const token of value.trim().split(/\s+/)) {
        const at = token.indexOf(':');
        if (at <= 0) return null;
        said.set(token.slice(0, at), token.slice(at + 1));
    }
    const h = said.get('h') ?? '';
    const v = said.get('v') ?? '';
    if (!ANCHORS.has(h) || !ANCHORS.has(v)) return null;
    const whole = (raw: string | undefined): number | null => (raw !== undefined && /^-?\d{1,6}$/.test(raw) ? Number(raw) : null);
    // A distance that is there must be read: one this cannot read is no placement at all, not a missing one.
    if (['x', 'y'].some((key) => said.has(key) && whole(said.get(key)) === null)) return null;
    const xspec = said.get('xspec') ?? null;
    const yspec = said.get('yspec') ?? null;
    if ((xspec !== null && !XSPECS.has(xspec)) || (yspec !== null && !YSPECS.has(yspec))) return null;
    const gaps = (said.get('gap') ?? '0,0,0,0').split(',');
    if (gaps.length !== 4 || gaps.some((g) => !/^\d{1,6}$/.test(g))) return null;
    const [left, right, top, bottom] = gaps.map(Number) as [number, number, number, number];

    return {
        h: h as TableFloat['h'],
        v: v as TableFloat['v'],
        x: whole(said.get('x')),
        xspec,
        y: whole(said.get('y')),
        yspec,
        gap: { left, right, top, bottom },
        overlapNever: said.get('overlap') === 'never',
    };
}

/** How a floating table is drawn in the text column: on which side, how far in, and how far down from its place. */
export interface FloatDrawing {
    readonly side: 'left' | 'right' | 'center';
    /** From the column's left edge to the table's, in pixels. */
    readonly leftPx: number;
    /** Down from where its paragraph puts it (negative is up), in pixels. */
    readonly downPx: number;
}

/**
 * Where a floating table is drawn: beside the text, left or right in the column by its offset (the side its middle is
 * on) or as its alignment says, and down from its place by its offset where that is measured from the text. A table
 * placed from the margin or the page is drawn at its place in the text (first version).
 */
export function floatDrawing(float: TableFloat, widthPx: number, page: FloatPage): FloatDrawing {
    const columnPx = Math.max(0, page.widthPx - page.marginLeftPx - page.marginRightPx);
    const downPx = float.v === 'text' && float.y !== null ? float.y / TWIPS_PER_PX : 0;
    const spec = float.xspec;
    if (spec === 'left' || spec === 'inside') return { side: 'left', leftPx: 0, downPx };
    if (spec === 'right' || spec === 'outside') return { side: 'right', leftPx: Math.max(0, columnPx - widthPx), downPx };
    if (spec === 'center') return { side: 'center', leftPx: Math.max(0, (columnPx - widthPx) / 2), downPx };
    const fromColumn = (float.x ?? 0) / TWIPS_PER_PX - (float.h === 'page' ? page.marginLeftPx : 0);
    const leftPx = Math.min(Math.max(0, fromColumn), Math.max(0, columnPx - widthPx));
    return { side: leftPx + widthPx / 2 > columnPx / 2 ? 'right' : 'left', leftPx, downPx };
}

/** The style of a floating table's wrapper: a CSS float at its side and offset, with the clear space text keeps. */
export function floatStyle(float: TableFloat, widthPx: number, page: FloatPage): string {
    const drawn = floatDrawing(float, widthPx, page);
    const columnPx = Math.max(0, page.widthPx - page.marginLeftPx - page.marginRightPx);
    const px = (n: number): string => `${Math.round(n * 100) / 100}px`;
    const below = `margin-bottom: ${px(float.gap.bottom / TWIPS_PER_PX)}`;
    const down = `margin-top: ${px(drawn.downPx)}`;
    const width = `width: ${px(widthPx)}`;
    if (drawn.side === 'center') return [width, 'margin-left: auto', 'margin-right: auto', down, below].join('; ');
    if (drawn.side === 'left') {
        return [width, 'float: left', `margin-left: ${px(drawn.leftPx)}`, `margin-right: ${px(float.gap.right / TWIPS_PER_PX)}`, down, below].join('; ');
    }
    return [width, 'float: right', `margin-right: ${px(Math.max(0, columnPx - drawn.leftPx - widthPx))}`,
        `margin-left: ${px(float.gap.left / TWIPS_PER_PX)}`, down, below].join('; ');
}

/**
 * The floating table as the layout engine is told it: exactly where it is drawn (from the column's left edge, down from
 * its paragraph), so the engine's pages break where the browser draws, at every zoom.
 */
export function flowFloatOf(float: TableFloat, table: FlowTable, widthPx: number, heightPx: number, page: FloatPage): FlowFloatingTable {
    const drawn = floatDrawing(float, widthPx, page);
    return {
        table,
        horizontal: { relativeTo: 'column', offsetPx: drawn.leftPx },
        vertical: { relativeTo: 'paragraph', offsetPx: drawn.downPx },
        marginTopPx: float.gap.top / TWIPS_PER_PX,
        marginBottomPx: float.gap.bottom / TWIPS_PER_PX,
        marginLeftPx: float.gap.left / TWIPS_PER_PX,
        marginRightPx: float.gap.right / TWIPS_PER_PX,
        widthPx,
        heightPx,
    };
}

/** The table node's attribute for its placement: read from the server's markup, written back as read (drawing only). */
export const tableFloatAttribute = () => ({
    float: {
        default: null as string | null,
        parseHTML: (element: HTMLElement): string | null => element.getAttribute(TABLE_FLOAT_ATTRIBUTE),
        renderHTML: (attrs: Record<string, unknown>): Record<string, string> =>
            (typeof attrs['float'] === 'string' ? { [TABLE_FLOAT_ATTRIBUTE]: attrs['float'] } : {}),
    },
});
