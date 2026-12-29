import type { ResolvedPos } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { TableMap } from '@tiptap/pm/tables';
import { WORD_CELL_MARGIN_TWIPS } from './table-from-file';

/** What a new table of a Word file states of itself: a line of half a point on every side and the margins of Word's cells. */
const NEW_TABLE = {
    borderEighths: 4,
    // Empty: a line without a colour of its own, which Word draws in black.
    borderColor: '',
    cellMarginTwips: WORD_CELL_MARGIN_TWIPS.vertical,
    cellMarginHorizontalTwips: WORD_CELL_MARGIN_TWIPS.horizontal,
} as const;

/** One pixel of the page in twentieths of a point. */
const TWIPS_PER_PX = 15;
const isWide = (value: unknown): value is number => typeof value === 'number' && value > 0;

/** How many tables stand around a place of the text. */
export function tablesAround($at: ResolvedPos): number {
    let tables = 0;
    for (let depth = $at.depth; depth > 0; depth--) if ($at.node(depth).type.name === 'table') tables++;
    return tables;
}

/**
 * How wide the text may be at a place, in pixels of the page: as wide as the text of the page, and in a cell as wide as
 * the cell without its margins. A cell that states no width has its share of its table.
 */
export function roomAt($at: ResolvedPos, textWidthPx: number): number {
    let room = textWidthPx;
    let columns = 1;
    let margin = 0;
    for (let depth = 1; depth <= $at.depth; depth++) {
        const node = $at.node(depth);
        const role = node.type.spec['tableRole'] as string | undefined;
        if (role === 'table') {
            columns = TableMap.get(node).width;
            margin = (typeof node.attrs['cellMarginHorizontalTwips'] === 'number' ? node.attrs['cellMarginHorizontalTwips'] : WORD_CELL_MARGIN_TWIPS.horizontal) / TWIPS_PER_PX;
            if (isWide(node.attrs['widthTwips'])) room = node.attrs['widthTwips'] / TWIPS_PER_PX;
        } else if (role === 'cell' || role === 'header_cell') {
            const stated = node.attrs['colwidth'] as readonly (number | null)[] | null;
            const own = stated !== null && stated.length > 0 && stated.every(isWide)
                ? stated.reduce((sum, width) => sum + width, 0)
                : room * (node.attrs['colspan'] as number) / columns;
            room = own - 2 * margin;
        }
    }
    return room;
}

/** The columns of a new table in whole pixels, which together are no wider than the room. */
export function columnsIn(roomPx: number, columns: number): number[] {
    const whole = Math.max(columns, Math.floor(roomPx));
    const each = Math.floor(whole / columns);
    return Array.from({ length: columns }, (_, i) => each + (i < whole - each * columns ? 1 : 0));
}

/**
 * States on the table the caret stands in, the one just put in, what a new table of a Word file has, and on each of its
 * cells how wide its column is: a save that finds no width writes one that has nothing to do with the paper, and the table
 * then ends before the text does, or runs off the page. In the same step, so one undo takes all of it back.
 */
export function asInAFile(tr: Transaction, roomPx: number | null): void {
    const { $from } = tr.selection;
    let depth = $from.depth;
    while (depth > 0 && $from.node(depth).type.name !== 'table') depth--;
    if (depth === 0) return;
    const table = $from.node(depth);
    const pos = $from.before(depth);
    tr.setNodeMarkup(pos, undefined, { ...table.attrs, ...NEW_TABLE });
    if (roomPx === null) return;
    const map = TableMap.get(table);
    const widths = columnsIn(roomPx, map.width);
    for (const offset of map.map) {
        tr.setNodeMarkup(pos + 1 + offset, undefined, { ...table.nodeAt(offset)!.attrs, colwidth: [widths[map.findCell(offset).left]] });
    }
}
