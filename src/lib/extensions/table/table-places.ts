import type { Node as PmNode } from '@tiptap/pm/model';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { CellSelection, TableMap, cellAround } from '@tiptap/pm/tables';
import type { EditorView } from '@tiptap/pm/view';
import { isFloatingTable } from './table-float-plugin';
import { rulesAboveRows } from './table-from-file';

/** A table of the document as it is drawn: where it begins, and its element on the page. */
export interface DrawnTable {
    readonly pos: number;
    readonly node: PmNode;
    readonly map: TableMap;
    readonly dom: HTMLTableElement;
}

/** What the pointer is over: a row from its left, a column from above, the line right of a column or the line under a row. */
export interface TablePlace {
    readonly kind: 'row' | 'column' | 'column-line' | 'row-line';
    readonly table: DrawnTable;
    readonly index: number;
}

/** How near is near, in pixels of the screen: a line, the strip left of the rows and the one above the columns. */
const NEAR = { column: 5, row: 4, left: 14, above: 10 } as const;
/** And over a line of text beside the table: a click there is meant for the text. */
const NEAR_OVER_TEXT = 3;
/** The least a column may be, in pixels of the page, and what a row may be, in points: Word goes no higher. */
const COLUMN_LEAST_PX = 20;
const ROW_PT = { least: 1, most: 1584 } as const;

function drawnTable(view: EditorView, pos: number, node: PmNode): DrawnTable | null {
    const drawn = view.nodeDOM(pos);
    const dom = drawn instanceof HTMLTableElement ? drawn : drawn instanceof HTMLElement ? drawn.querySelector('table') : null;
    return dom === null ? null : { pos, node, map: TableMap.get(node), dom };
}

/** The table that begins at this place of the document, if one still does. */
export function tableAt(view: EditorView, pos: number): DrawnTable | null {
    const node = pos >= 0 && pos < view.state.doc.content.size ? view.state.doc.nodeAt(pos) : null;
    return node?.type.name === 'table' ? drawnTable(view, pos, node) : null;
}

/** The innermost table around the selection. */
export function tableOfSelection(view: EditorView): DrawnTable | null {
    const { $from } = view.state.selection;
    for (let depth = $from.depth; depth > 0; depth--) {
        if ($from.node(depth).type.name === 'table') return tableAt(view, $from.before(depth));
    }
    return null;
}

/** The cell an element belongs to; a header drawn again on the next page is none, and neither is the gap between two pages. */
function cellOf(view: EditorView, target: EventTarget | null): { table: DrawnTable; dom: HTMLElement; box: ReturnType<TableMap['findCell']> } | null {
    const dom = target instanceof Element ? target.closest<HTMLElement>('td, th') : null;
    if (dom === null || !view.dom.contains(dom)) return null;
    const $cell = cellAround(view.state.doc.resolve(view.posAtDOM(dom, 0)));
    if ($cell === null || view.nodeDOM($cell.pos) !== dom) return null;
    const table = tableAt(view, $cell.before(-1));
    return table === null ? null : { table, dom, box: table.map.findCell($cell.pos - $cell.start(-1)) };
}

/** Every table of the document, the inner ones after the ones around them. */
function tables(view: EditorView): DrawnTable[] {
    const found: DrawnTable[] = [];
    view.state.doc.descendants((node, pos) => {
        if (node.type.name === 'table') {
            const table = drawnTable(view, pos, node);
            if (table !== null) found.push(table);
        }
        return !node.isTextblock;
    });
    return found;
}

/**
 * Where a table stands on the screen, its border with it. One that begins a page has the gap between the pages drawn inside it,
 * above its first row: that is not the table.
 */
export function standing(view: EditorView, table: DrawnTable): DOMRect {
    const box = table.dom.getBoundingClientRect(), first = view.nodeDOM(table.pos + 1);
    if (!(first instanceof HTMLElement) || first.previousElementSibling === null) return box;
    const { top } = first.getBoundingClientRect();
    return new DOMRect(box.left, top, box.width, box.bottom - top);
}

/** Where each row stands on the screen. */
function rowEdges(view: EditorView, table: DrawnTable): { top: number; bottom: number }[] {
    const edges: { top: number; bottom: number }[] = [];
    table.node.forEach((_row, offset) => {
        const row = view.nodeDOM(table.pos + 1 + offset);
        const box = row instanceof HTMLElement ? row.getBoundingClientRect() : null;
        edges.push({ top: box?.top ?? 0, bottom: box?.bottom ?? 0 });
    });
    return edges;
}

/** Where the columns begin and end on the screen, one number more than there are columns. An edge no cell has is set between its neighbours. */
export function columnEdges(view: EditorView, table: DrawnTable): number[] {
    const { map } = table;
    const edges: (number | null)[] = Array.from({ length: map.width + 1 }, () => null);
    for (const offset of new Set(map.map)) {
        const cell = view.nodeDOM(table.pos + 1 + offset);
        if (!(cell instanceof HTMLElement)) continue;
        const box = map.findCell(offset), drawn = cell.getBoundingClientRect();
        edges[box.left] ??= drawn.left;
        edges[box.right] ??= drawn.right;
    }
    const whole = table.dom.getBoundingClientRect();
    edges[0] ??= whole.left;
    edges[map.width] ??= whole.right;
    for (let i = 1; i < map.width; i++) {
        if (edges[i] !== null) continue;
        let next = i + 1;
        while (edges[next] === null) next++;
        const before = edges[i - 1]!;
        edges[i] = before + (edges[next]! - before) / (next - i + 1);
    }
    return edges as number[];
}

const within = (edges: readonly { top: number; bottom: number }[], y: number): number => {
    const at = edges.findIndex((edge) => y < edge.bottom);
    return at < 0 ? edges.length - 1 : at;
};

/** The row at a height of the screen, the nearest one above the first and below the last. */
export const rowAt = (view: EditorView, table: DrawnTable, y: number): number => within(rowEdges(view, table), y);

/** The column at a place of the screen, the nearest one left of the first and right of the last. */
export function columnAt(view: EditorView, table: DrawnTable, x: number): number {
    const edges = columnEdges(view, table);
    return within(edges.slice(1).map((right, i) => ({ top: edges[i], bottom: right })), x);
}

/** What of a table the pointer is over, or null for the text of a cell and for everything that is no table. */
export function placeAt(view: EditorView, target: EventTarget | null, x: number, y: number): TablePlace | null {
    const over = cellOf(view, target);
    if (over !== null) {
        const { table, box } = over, cell = over.dom.getBoundingClientRect();
        const column = Math.min(NEAR.column, cell.width / 4), row = Math.min(NEAR.row, cell.height / 4);
        if (cell.right - x <= column) return { kind: 'column-line', table, index: box.right - 1 };
        if (x - cell.left <= column) return box.left > 0 ? { kind: 'column-line', table, index: box.left - 1 } : { kind: 'row', table, index: rowAt(view, table, y) };
        if (cell.bottom - y <= row) return { kind: 'row-line', table, index: box.bottom - 1 };
        if (y - cell.top <= row) return box.top > 0 ? { kind: 'row-line', table, index: box.top - 1 } : { kind: 'column', table, index: columnAt(view, table, x) };
        return null;
    }
    const free = !(target instanceof Element) || target === view.dom || !view.dom.contains(target) || target.closest('.tableWrapper') !== null;
    const near = free ? NEAR : { column: NEAR_OVER_TEXT, row: NEAR_OVER_TEXT, left: NEAR_OVER_TEXT, above: NEAR_OVER_TEXT };
    for (const table of tables(view).reverse()) {
        const box = standing(view, table);
        if (x < box.left - near.left || x > box.right + near.column || y < box.top - near.above || y > box.bottom + near.row) continue;
        // The outer half of the border is the table's and no cell's: whoever aims at the line itself is there.
        const columns = columnEdges(view, table), rows = rowEdges(view, table);
        // Beside a row, and not beside the gap between two pages.
        const beside = rows.some((row) => y >= row.top && y <= row.bottom), across = x >= box.left && x <= box.right;
        if (beside && x < columns[0]) return { kind: 'row', table, index: rowAt(view, table, y) };
        if (across && y < rows[0].top) return { kind: 'column', table, index: columnAt(view, table, x) };
        if (beside && x >= columns[columns.length - 1]) return { kind: 'column-line', table, index: table.map.width - 1 };
        if (across && y >= rows[rows.length - 1].bottom) return { kind: 'row-line', table, index: table.map.height - 1 };
    }
    return null;
}

/** Where the text of a block begins on the screen. One that opens a page has the gap between the pages drawn at its start: that is not the text. */
export function textTop(block: HTMLElement): number {
    let first = block.firstChild;
    while (first instanceof HTMLElement && !first.classList.contains('cms-page-gap')) first = first.firstChild;
    return first instanceof HTMLElement ? first.getBoundingClientRect().bottom : block.getBoundingClientRect().top;
}

/** The table whose handle the pointer may want: the one it is over, or just beside or above. */
export function tableNear(view: EditorView, target: EventTarget | null, x: number, y: number, room: number): DrawnTable | null {
    const over = cellOf(view, target);
    if (over !== null) return over.table;
    return tables(view).reverse().find((table) => {
        const box = standing(view, table);
        return x >= box.left - room && x <= box.right && y >= box.top - room && y <= box.bottom;
    }) ?? null;
}

/** Rows or columns from one to another, whole, as a selection of cells: a merged cell brings all it covers. */
export function cellsOf(doc: PmNode, pos: number, what: 'row' | 'column', from: number, to: number): CellSelection {
    const map = TableMap.get(doc.nodeAt(pos)!);
    const cell = (row: number, column: number) => doc.resolve(pos + 1 + map.map[row * map.width + column]);
    return what === 'row'
        ? CellSelection.rowSelection(cell(from, 0), cell(to, map.width - 1))
        : CellSelection.colSelection(cell(0, from), cell(map.height - 1, to));
}

/** The whole table as a selection of cells. */
export const allCellsOf = (doc: PmNode, pos: number): CellSelection => cellsOf(doc, pos, 'row', 0, TableMap.get(doc.nodeAt(pos)!).height - 1);

/** The widths its cells state for the columns, in whole pixels; null where none does. */
export function statedWidths(table: PmNode, map: TableMap): (number | null)[] {
    const widths: (number | null)[] = Array.from({ length: map.width }, () => null);
    for (const offset of new Set(map.map)) {
        const stated = table.nodeAt(offset)?.attrs['colwidth'] as readonly number[] | null | undefined;
        const { left } = map.findCell(offset);
        stated?.forEach((width, i) => { if (width > 0) widths[left + i] ??= width; });
    }
    return widths;
}

/** How far the line right of a column may go, in pixels of the page: each of the two columns beside it keeps the least width. */
export function columnRoom(drawn: readonly number[], column: number): { least: number; most: number } {
    return {
        least: Math.min(0, COLUMN_LEAST_PX - drawn[column]),
        most: column + 1 < drawn.length ? Math.max(0, drawn[column + 1] - COLUMN_LEAST_PX) : Number.POSITIVE_INFINITY,
    };
}

/**
 * The line right of a column moved by so many pixels of the page, as in Word: what one column gains the next one gives, and the
 * line at the right edge makes the table itself wider or narrower. `drawn` is how wide each column is on the page. With `all`
 * every column states its width from then on, or the save would guess the others anew; a column that states one keeps it.
 */
export function moveColumnLine(tr: Transaction, pos: number, column: number, by: number, drawn: readonly number[], all: boolean): Transaction {
    const table = tr.doc.nodeAt(pos);
    if (table?.type.name !== 'table') return tr;
    const map = TableMap.get(table);
    const widths = statedWidths(table, map).map((stated, i) => stated ?? (all || i === column || i === column + 1 ? Math.round(drawn[i]) : null));
    const { least, most } = columnRoom(widths.map((width, i) => width ?? drawn[i]), column);
    const step = Math.round(Math.min(most, Math.max(least, by)));
    if (step === 0) return tr;
    widths[column] = widths[column]! + step;
    if (column + 1 < map.width) widths[column + 1] = widths[column + 1]! - step;
    else if (typeof table.attrs['widthTwips'] === 'number' && table.attrs['widthTwips'] > 0) {
        tr.setNodeMarkup(pos, undefined, { ...table.attrs, widthTwips: table.attrs['widthTwips'] + step * 15 });
    }
    return stateWidths(tr, pos, widths);
}

/** States these widths of the columns on every cell of the table at `pos`; a cell none of whose columns has one is left as it is. */
export function stateWidths(tr: Transaction, pos: number, widths: readonly (number | null)[]): Transaction {
    const table = tr.doc.nodeAt(pos)!;
    const map = TableMap.get(table);
    for (const offset of new Set(map.map)) {
        const cell = table.nodeAt(offset)!;
        const box = map.findCell(offset);
        const own = widths.slice(box.left, box.right).map((width) => width ?? 0);
        if (own.every((width) => width === 0) || JSON.stringify(own) === JSON.stringify(cell.attrs['colwidth'])) continue;
        tr.setNodeMarkup(pos + 1 + offset, undefined, { ...cell.attrs, colwidth: own });
    }
    return tr;
}

/**
 * The widths after a column more: it is as wide as the one it is made from, and then all of them are made smaller in the same
 * measure, so that the table stays as wide as it was. In whole pixels, together exactly what they were. Null where a column
 * states none: the widths are then the browser's and the writer's to share out, as before.
 */
export function widthsWithOneMore(widths: readonly (number | null)[], from: number, at: number): number[] | null {
    const stated = widths.filter((width) => width !== null);
    if (stated.length < widths.length) return null;
    const total = stated.reduce((sum, width) => sum + width, 0);
    const measure = total / (total + stated[from]);
    let exact = 0;
    let given = 0;
    return [...stated.slice(0, at), stated[from], ...stated.slice(at)].map((width) => {
        exact += width * measure;
        const own = Math.round(exact) - given;
        given += own;
        return own;
    });
}

/** The attributes of a row that is given a height in points, or none. One sized to its content alone would ignore it; an exact one stays exact. */
export const withHeight = (row: PmNode, points: number | null): Record<string, unknown> => {
    const height = points !== null && points > 0 ? Math.min(ROW_PT.most, points) : null;
    return { ...row.attrs, height, heightRule: height !== null && row.attrs['heightRule'] === 'exact' ? 'exact' : null };
};

/** The line under a row moved, so that the row is drawn this high, in pixels of the page. Text that needs more keeps it. */
export function moveRowLine(tr: Transaction, pos: number, row: number, heightPx: number): Transaction {
    const table = tr.doc.nodeAt(pos);
    if (table?.type.name !== 'table' || row >= table.childCount) return tr;
    // The line above a row of a file has room of its own beside the height the row states.
    const points = heightPx * 0.75 - (rulesAboveRows(table)[row] ?? 0);
    let at = pos + 1;
    for (let i = 0; i < row; i++) at += table.child(i).nodeSize;
    return tr.setNodeMarkup(at, undefined, withHeight(table.child(row), Math.max(ROW_PT.least, Math.round(points * 20) / 20)));
}

/** The rows of the innermost table that are selected, or the one the caret is in, by where they begin. */
export function selectedRows(state: EditorState): { pos: number; node: PmNode }[] {
    const { selection } = state;
    if (selection instanceof CellSelection) {
        const table = selection.$anchorCell.node(-1), start = selection.$anchorCell.start(-1);
        const rect = TableMap.get(table).rectBetween(selection.$anchorCell.pos - start, selection.$headCell.pos - start);
        const rows: { pos: number; node: PmNode }[] = [];
        table.forEach((node, offset, index) => { if (index >= rect.top && index < rect.bottom) rows.push({ pos: start + offset, node }); });
        return rows;
    }
    const { $from } = selection;
    for (let depth = $from.depth; depth > 0; depth--) {
        if ($from.node(depth).type.name === 'tableRow') return [{ pos: $from.before(depth), node: $from.node(depth) }];
    }
    return [];
}

/** The place before the floating tables that stand right before this one: they belong to the paragraph after them. */
export function aboveFloats(doc: PmNode, pos: number): number {
    for (let before = doc.resolve(pos).nodeBefore; before !== null && isFloatingTable(before); before = doc.resolve(pos).nodeBefore) pos -= before.nodeSize;
    return pos;
}

const inTheText = (node: PmNode | null): boolean => node?.type.name === 'table' && !isFloatingTable(node);

/** An empty paragraph after a table that another one follows, or nothing: a Word file draws two such tables as one, and ends with a paragraph. */
function setApart(tr: Transaction, pos: number): void {
    const { nodeBefore, nodeAfter } = tr.doc.resolve(pos);
    if (inTheText(nodeBefore) && (nodeAfter === null || inTheText(nodeAfter))) tr.insert(pos, tr.doc.type.schema.nodes['paragraph'].create());
}

/** A block of the text moved to stand before what begins at `to`; null where it would stand where it does. */
export function moveBlock(state: EditorState, from: number, to: number): Transaction | null {
    const node = state.doc.nodeAt(from);
    if (node === null || (to >= from && to <= from + node.nodeSize)) return null;
    const tr = state.tr.delete(from, from + node.nodeSize);
    const at = tr.mapping.map(to);
    tr.insert(at, node);
    if (node.type.name !== 'table') return tr;
    // Both its new sides, and the place it left, where two others may have come together: each may push it on.
    const placed = tr.steps.length;
    setApart(tr, at + node.nodeSize);
    setApart(tr, at);
    setApart(tr, tr.mapping.map(from));
    return tr.setSelection(allCellsOf(tr.doc, tr.mapping.slice(placed).map(at)));
}
