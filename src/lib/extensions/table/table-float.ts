import type { EditorView } from '@tiptap/pm/view';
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
    /**
     * For a table placed from the page or the margin: how far down from its paragraph it is drawn, by the table's
     * position in the document, once the pages are laid out (see pageAnchoredDownPx). Absent before the first layout.
     */
    readonly downPx?: Readonly<Record<number, number>>;
    /** What a table's box differs by from the table where another one shares its room, by its position (see sharedRoom). */
    readonly boxes?: Readonly<Record<number, FloatBox>>;
    /** How much later than its top and earlier than its foot the text keeps clear of a table, by its position (see textBand). */
    readonly bands?: Readonly<Record<number, TextBand>>;
    /**
     * The tables in the text the layout left beside floating ones, by their position, and the side those are drawn on.
     * There alone such a table is not held below: on its other side it starts below them, as every other table does.
     */
    readonly beside?: Readonly<Record<number, FloatSide>>;
}

/** Where the floating tables beside a table in the text are drawn; one in the middle counts for both sides. */
export type FloatSide = 'left' | 'right' | 'both';

/** The part of a floating table the text beside it is drawn clear of, less than the whole of it. */
export interface TextBand {
    /** From this far below the table's top, in pixels. */
    readonly topPx: number;
    /** To this far above its foot, the clear space below it included. */
    readonly footPx: number;
}

/** A line of the text as the layout placed it, in pixels down its page. */
export interface LineOnPage {
    readonly topPx: number;
    /** Where its letters end; the line may go on below them by its spacing. */
    readonly lettersEndPx: number;
    readonly endPx: number;
}

/**
 * How far the text may be drawn into a floating table's height where the layout put a line clear of it: more than the
 * pixels of the screen its lines are rounded to. Far less than a line, so no line beside a table is freed.
 */
const BAND_SLACK_PX = 5;

/**
 * Where the text starts and stops keeping clear of a floating table, so that the browser draws each line where the
 * layout put it. The browser goes by the whole box of a line and by whole pixels of the screen: a heading whose spacing
 * reaches 2pt into a table, or a line that starts at a table's very foot, met the table after all and ran down the gap
 * beside it, letter under letter.
 */
export function textBand(topPx: number, footPx: number, lines: readonly LineOnPage[]): TextBand | null {
    const over = lines.filter((line) => line.topPx < topPx && line.lettersEndPx <= topPx && line.endPx > topPx - BAND_SLACK_PX);
    const under = lines.some((line) => line.topPx >= footPx - 0.5 && line.topPx < footPx + BAND_SLACK_PX);
    if (over.length === 0 && !under) return null;

    return {
        topPx: over.length === 0 ? 0 : Math.max(0, ...over.map((line) => line.endPx - topPx)) + BAND_SLACK_PX,
        footPx: under ? BAND_SLACK_PX : 0,
    };
}

/** What the box of a floating table, which other floats and the text keep clear of, differs by from the table itself. */
export interface FloatBox {
    /** More room below the table than its own clear space, or less where negative, in pixels. */
    readonly belowPx: number;
    /** The text keeps clear from the table's paragraph on, not only from its top. */
    readonly fromParagraph: boolean;
    /**
     * How far below its paragraph a table before it reaches that ends above its own top: the text keeps clear down to
     * there and again from the top on, and has the room between the two.
     */
    readonly aboveToPx?: number;
    /** The table's height as the layout counts it. */
    readonly heightPx: number;
}

/** A floating table as the layout placed it, in pixels down its page. */
export interface FloatOnPage {
    /** The table's position in the document. */
    readonly offset: number;
    readonly page: number;
    readonly side: FloatDrawing['side'];
    /** The first line of the paragraph it is anchored to. */
    readonly paragraphPx: number;
    /** Its top, the clear space above it included. */
    readonly topPx: number;
    readonly heightPx: number;
    /** Its foot, the clear space below it included. */
    readonly footPx: number;
    /** The file keeps it apart from other floating tables. */
    readonly apart: boolean;
}

/**
 * The boxes of the tables that share their room with another one on the same side of the page.
 *
 * Word draws two floating tables where the file places them, one over the other if need be. Two CSS floats never
 * overlap: the later one went to the other side of the page, or below the first, and the text between them with it. So
 * the first one's box ends where the later one's begins, at the later one's paragraph, and the later one's box keeps
 * the text clear of both from there on: down to the lower of the two feet. Where the first ends above the later one's
 * top, the room between them stays the text's: dessert.docx, page 1, where a heading stands there.
 */
export function sharedRoom(floats: readonly FloatOnPage[]): Record<number, FloatBox> {
    const boxes: Record<number, FloatBox> = {};
    const feet = new Map(floats.map((float) => [float, float.footPx]));
    floats.forEach((later, index) => {
        for (const first of floats.slice(0, index)) {
            const foot = feet.get(first) ?? 0;
            if (first.page !== later.page || first.side !== later.side || later.side === 'center') continue;
            if (first.apart || later.apart || foot <= later.paragraphPx) continue;

            feet.set(later, Math.max(feet.get(later) ?? 0, foot));
            // A pixel less than its room, so that a rounding never makes the two meet; never less than nothing.
            feet.set(first, Math.max(first.paragraphPx, later.paragraphPx - 1));
            const met = boxes[later.offset];
            boxes[later.offset] = foot >= later.topPx || met?.fromParagraph === true
                ? { belowPx: 0, fromParagraph: true, heightPx: later.heightPx }
                : {
                    belowPx: 0, fromParagraph: false, heightPx: later.heightPx,
                    aboveToPx: Math.max(met?.aboveToPx ?? 0, foot - later.paragraphPx),
                };
            boxes[first.offset] ??= { belowPx: 0, fromParagraph: false, heightPx: first.heightPx };
        }
    });
    for (const [float, foot] of feet) {
        const box = boxes[float.offset];
        if (box !== undefined) boxes[float.offset] = { ...box, belowPx: foot - float.footPx };
    }

    return boxes;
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
    /** From the column's left edge to the table's, in pixels; negative in the margin. */
    readonly leftPx: number;
    /** Down from where its paragraph puts it (negative is up), in pixels. */
    readonly downPx: number;
}

/**
 * Where a floating table is drawn: beside the text, left or right in the column by its offset (the side its middle is
 * on) or as its alignment says, and down from its paragraph: by its offset where that is measured from the text, and
 * by `placedDownPx` (where the laid-out page put it) where it is measured from the margin or the page.
 */
export function floatDrawing(float: TableFloat, widthPx: number, page: FloatPage, placedDownPx?: number): FloatDrawing {
    const columnPx = Math.max(0, page.widthPx - page.marginLeftPx - page.marginRightPx);
    const downPx = placedDownPx ?? (float.v === 'text' ? (float.y ?? 0) / TWIPS_PER_PX : 0);
    const spec = float.xspec;
    if (spec === 'left' || spec === 'inside') return { side: 'left', leftPx: 0, downPx };
    if (spec === 'right' || spec === 'outside') return { side: 'right', leftPx: Math.max(0, columnPx - widthPx), downPx };
    if (spec === 'center') return { side: 'center', leftPx: Math.max(0, (columnPx - widthPx) / 2), downPx };
    const fromColumn = (float.x ?? 0) / TWIPS_PER_PX - (float.h === 'page' ? page.marginLeftPx : 0);
    // A distance is kept as it is, into the margin too: Word holds such a table at the left edge of the paper and nowhere else.
    const leftPx = Math.max(-page.marginLeftPx, fromColumn);
    return { side: leftPx + widthPx / 2 > columnPx / 2 ? 'right' : 'left', leftPx, downPx };
}

/** A shape as wide as its box from its top to `above` and from `from` to `end`; between them nothing but the box's own edge. */
function twoPieces(side: 'left' | 'right', above: string, from: string, end: string): string {
    const [edge, far] = side === 'left' ? ['0', '100%'] : ['100%', '0'];
    return `polygon(${edge} 0, ${far} 0, ${far} ${above}, ${edge} ${above}, ${edge} ${from}, ${far} ${from}, ${far} ${end}, ${edge} ${end})`;
}

/** The style of a floating table's wrapper: a CSS float at its side and offset, with the clear space text keeps. */
export function floatStyle(float: TableFloat, widthPx: number, page: FloatPage, placedDownPx?: number, box?: FloatBox, band?: TextBand): string {
    const drawn = floatDrawing(float, widthPx, page, placedDownPx);
    const columnPx = Math.max(0, page.widthPx - page.marginLeftPx - page.marginRightPx);
    const px = (n: number): string => `${Math.round(n * 100) / 100}px`;
    const below = `margin-bottom: ${px(float.gap.bottom / TWIPS_PER_PX + (box?.belowPx ?? 0))}`;
    // Pushed down by a margin, a float would keep the text out of the room above it too, so a heading over the table
    // wrapped into the gap beside it. The shape that text avoids starts at the table, as the engine wraps it. A band is
    // counted from the top of the table, which may stand above the paragraph where the box begins.
    const from = box?.fromParagraph === true ? 0 : Math.max(0, drawn.downPx + (band?.topPx ?? 0));
    // The box of a table that shares its room ends where the shared room does, not at the table's own foot.
    const above = box?.aboveToPx ?? 0;
    const to = box === undefined || (above > 0 && box.belowPx === 0) ? band?.footPx ?? 0 : 0;
    // The sum adds a length below nothing: the check for dashes in UI text takes a hyphen between two spaces for one.
    const shape = above > 0 && above < from
        ? twoPieces(drawn.side === 'right' ? 'right' : 'left', px(above), px(from), to > 0 ? `calc(100% + ${px(-to)})` : '100%')
        : `inset(${px(above > 0 ? 0 : from)} 0 ${to > 0 ? px(to) : 0} 0)`;
    const down = from > 0 || to > 0
        ? `margin-top: ${px(drawn.downPx)}; shape-outside: ${shape} margin-box`
        : `margin-top: ${px(drawn.downPx)}`;
    // A browser rounds a table's lines to whole pixels of the screen and may draw it higher than it is counted: by
    // that pixel a box that ends where another begins met it after all. So that box has the height that was counted,
    // and the table may stand out of it. Tables that share their room are drawn whole, the later one on top: the cells
    // of an editor's table are positioned, and those of the first one were drawn over the second one's upper line.
    const height = box !== undefined && box.belowPx < 0 ? `; height: ${px(box.heightPx)}` : '';
    const width = `width: ${px(widthPx)}${height}${box === undefined ? '' : '; isolation: isolate'}`;
    if (drawn.side === 'center') return [width, 'margin-left: auto', 'margin-right: auto', down, below].join('; ');
    if (drawn.side === 'left') {
        return [width, 'float: left', `margin-left: ${px(drawn.leftPx)}`, `margin-right: ${px(float.gap.right / TWIPS_PER_PX)}`, down, below].join('; ');
    }
    return [width, 'float: right', `margin-right: ${px(columnPx - drawn.leftPx - widthPx)}`,
        `margin-left: ${px(float.gap.left / TWIPS_PER_PX)}`, down, below].join('; ');
}

/**
 * How high the browser drew the block at a position. A floating table is measured by the table and not by the box around
 * it: that can have the height the layout before counted (floatStyle), and measured by it a table that has grown or
 * shrunk since would keep that height for good.
 */
export function drawnHeightPx(view: Pick<EditorView, 'nodeDOM'>, pos: number): number | null {
    const node = view.nodeDOM(pos);
    if (!(node instanceof HTMLElement)) return null;

    const table = node.hasAttribute('data-floating') ? node.querySelector(':scope > table') : null;

    return (table ?? node).getBoundingClientRect().height;
}

/**
 * The floating table as the layout engine is told it: across, exactly where it is drawn (from the column's left edge);
 * down, from its paragraph, or from the top of the page or of the margin as the file places it. The browser then draws a
 * table placed from the page where the engine put it (pageAnchoredDownPx), so the two agree at every zoom.
 */
export function flowFloatOf(float: TableFloat, table: FlowTable, widthPx: number, heightPx: number, page: FloatPage): FlowFloatingTable {
    const drawn = floatDrawing(float, widthPx, page);
    return {
        table,
        horizontal: { relativeTo: 'column', offsetPx: drawn.leftPx },
        vertical: float.v === 'text'
            ? { relativeTo: 'paragraph', offsetPx: drawn.downPx }
            : { relativeTo: float.v, offsetPx: (float.y ?? 0) / TWIPS_PER_PX },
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

/**
 * How far down from its paragraph a table placed from the page or the margin is drawn: its place on the page (the
 * page's top or the margin's, plus its offset) less where its paragraph's first line is on that page. Negative lifts it.
 */
export function pageAnchoredDownPx(float: TableFloat, marginTopPx: number, paragraphTopPx: number): number {
    const origin = float.v === 'page' ? 0 : marginTopPx;

    return origin + (float.y ?? 0) / TWIPS_PER_PX - paragraphTopPx;
}

/**
 * How far below its margin CSS drew a floating table, measured against the paragraph it is anchored to (the first
 * block after it that is neither floating nor a table, as flowBlocksFromDoc anchors it); 0 where it was not pushed or
 * has no such paragraph.
 *
 * A table is moved down from its paragraph by a top margin, and a float's margin box, margin included, starts at its
 * paragraph: where earlier floats leave that line too little room for its width, CSS moves the whole box down until
 * they do, and the table with it (dessert.docx page 1: 22px). Taking the push off its margin puts it back: the box then
 * starts where CSS lets it, and the table where the layout put it. Measure at full size (atFullSize).
 */
export function floatPushPx(wrapper: HTMLElement, downPx: number): number {
    let anchor = wrapper.nextElementSibling;
    while (anchor !== null && (anchor.hasAttribute('data-floating') || isTableElement(anchor))) {
        anchor = anchor.nextElementSibling;
    }
    if (anchor === null) return 0;
    const pushed = wrapper.getBoundingClientRect().top - anchor.getBoundingClientRect().top - downPx;

    return pushed > 0 ? pushed : 0;
}

/** A table as the editor draws it: the table itself, or the wrapper the table view puts round it. */
function isTableElement(element: Element): boolean {
    return element.tagName === 'TABLE' || element.classList.contains('tableWrapper');
}

/**
 * How far down from its paragraph a table placed from the text is drawn: its own offset, but never higher than the top
 * margin of the page its paragraph is on, as the layout engine places it. A paragraph at the head of a page would
 * otherwise carry a lifted table up across the gap onto the page before.
 */
export function textAnchoredDownPx(float: TableFloat, marginTopPx: number, paragraphTopPx: number): number {
    return Math.max((float.y ?? 0) / TWIPS_PER_PX, marginTopPx - paragraphTopPx);
}
