import type { Attrs, Node as PmNode } from '@tiptap/pm/model';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { addColSpan, columnIsHeader, isInTable, rowIsHeader, selectedRect, tableNodeTypes } from '@tiptap/pm/tables';
import { statedWidths, stateWidths, widthsWithOneMore } from './table-places';

/**
 * A row or a column more, made from the one beside it, as in Word: its cells take the borders, the fill and the
 * alignment of the cells they are made from, and their empty paragraph the format of the last one there. The stock
 * commands make bare cells, so a row more in a shaded table was a white one with no lines.
 */
export type Side = 'before' | 'after';
type Dispatch = ((tr: Transaction) => void) | undefined;

/** The blocks an empty copy is made of; a list, a table or a picture is not begun anew in the new cell. */
const COPIED = ['paragraph', 'heading'];

/**
 * An empty cell with the look of `cell`, what its file says about it and this editor cannot show (`keep`) included. A row or
 * a column of headings is followed by plain cells, as the stock commands do.
 */
function cellLike(cell: PmNode, plain: boolean, size: Attrs): PmNode | null {
    const type = plain ? tableNodeTypes(cell.type.schema)['cell'] : cell.type;
    const last = cell.lastChild;
    const block = last !== null && COPIED.includes(last.type.name) ? last.type.create(last.attrs) : undefined;

    return type.createAndFill({ ...cell.attrs, ...size }, block);
}

/**
 * A row above or below the selection, with the cells of the row it is made from: one over two columns is one there too.
 * A cell that goes on past the new row is made taller instead. The row repeats on every page only where it stands above
 * one that does: Word repeats the rows from the first one on, and one that does not repeat would end them.
 */
export function insertRow(state: EditorState, dispatch: Dispatch, side: Side): boolean {
    if (!isInTable(state)) return false;
    if (dispatch === undefined) return true;

    const { map, table, tableStart, top, bottom } = selectedRect(state);
    const from = side === 'before' ? top : bottom - 1;
    const at = side === 'before' ? top : bottom;
    const plain = rowIsHeader(map, table, from);
    const tr = state.tr;
    const cells: PmNode[] = [];

    for (let col = 0; col < map.width;) {
        const pos = map.map[from * map.width + col];
        const cell = table.nodeAt(pos) as PmNode;
        const goesOn = at > 0 && at < map.height && map.map[(at - 1) * map.width + col] === map.map[at * map.width + col];
        if (goesOn) {
            tr.setNodeMarkup(tableStart + pos, null, { ...cell.attrs, rowspan: (cell.attrs['rowspan'] as number) + 1 });
        } else {
            const like = cellLike(cell, plain, { rowspan: 1 });
            if (like !== null) cells.push(like);
        }
        col += cell.attrs['colspan'] as number;
    }

    let rowPos = tableStart;
    for (let row = 0; row < at; row++) rowPos += table.child(row).nodeSize;
    const source = table.child(from);
    const repeatHeader = at < table.childCount && table.child(at).attrs['repeatHeader'] === true;
    tr.insert(rowPos, source.type.create({ ...source.attrs, repeatHeader }, cells));
    dispatch(tr);

    return true;
}

/**
 * A column left or right of the selection, with the cells of the column it is made from: one over two rows is one there
 * too. A cell that goes on past the new column is made wider instead. Where every column states its
 * width the new one does too, and the table stays as wide as it was: a save gave a column without one what was left, a strip.
 */
export function insertColumn(state: EditorState, dispatch: Dispatch, side: Side): boolean {
    if (!isInTable(state)) return false;
    if (dispatch === undefined) return true;

    const { map, table, tableStart, left, right } = selectedRect(state);
    const from = side === 'before' ? left : right - 1;
    const at = side === 'before' ? left : right;
    const plain = columnIsHeader(map, table, from);
    const tr = state.tr;

    for (let row = 0; row < map.height;) {
        const pos = map.map[row * map.width + from];
        const cell = table.nodeAt(pos) as PmNode;
        const goesOn = at > 0 && at < map.width && map.map[row * map.width + at - 1] === map.map[row * map.width + at];
        if (goesOn) {
            tr.setNodeMarkup(tr.mapping.map(tableStart + pos), null, addColSpan(cell.attrs as Parameters<typeof addColSpan>[0], at - map.colCount(pos)));
        } else {
            const like = cellLike(cell, plain, { colspan: 1, colwidth: null });
            if (like !== null) tr.insert(tr.mapping.map(tableStart + map.positionAt(row, at, table)), like);
        }
        row += cell.attrs['rowspan'] as number;
    }
    const widths = widthsWithOneMore(statedWidths(table, map), from, at);
    dispatch(widths === null ? tr : stateWidths(tr, tableStart - 1, widths));

    return true;
}
