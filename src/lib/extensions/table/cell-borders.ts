import type { Editor } from '@tiptap/core';
import type { Node as PmNode } from '@tiptap/pm/model';
import { CellSelection, TableMap } from '@tiptap/pm/tables';

/** A cell's own borders as a Word file states them (`data-cell-lines`), saved; `data-lines` is only what shows. */
export const CELL_OWN_LINES_ATTRIBUTE = 'data-cell-lines';
/** A cell's own shading, a fill colour (`data-shading="RRGGBB"`), saved. */
export const CELL_SHADING_ATTRIBUTE = 'data-shading';
/** Where the text stands in a cell higher than it (`center` or `bottom`; none: at the top). Only to be drawn: a save does not read it. */
export const CELL_STANDS_ATTRIBUTE = 'data-cell-stands';

export type Side = 'top' | 'right' | 'bottom' | 'left';
export const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left'];

/** The kinds of line the editor sets; a file's other kinds are kept as they are where nothing changes them. */
export type LineKind = 'single' | 'double' | 'dashed' | 'dotted' | 'thick';

/** One side's own line: a width in eighths of a point (0: an explicit none), a colour, a kind. */
export interface OwnLine {
    readonly eighths: number;
    readonly color: string;
    readonly kind: string;
}

/** Which sides a press sets. */
export type BorderPreset = 'all' | 'outside' | 'inside' | 'none' | Side;

const SIDE_VALUE = /^(top|right|bottom|left|insideH|insideV):(\d{1,3})(?::([0-9A-Fa-f]{6}|auto):([A-Za-z]+))?$/;

/** The sides a value states, each with its own line; a side left out is the style's. Null for a value this cannot read. */
export function readOwnLines(value: string | null | undefined): Partial<Record<string, OwnLine>> | null {
    if (typeof value !== 'string' || value.trim() === '') return null;
    const out: Record<string, OwnLine> = {};
    for (const part of value.trim().split(/\s+/)) {
        const match = SIDE_VALUE.exec(part);
        if (match === null) return null;
        const eighths = Number(match[2]);
        if (eighths > 0 && match[3] === undefined) return null;
        out[match[1]] = { eighths, color: match[3] ?? 'auto', kind: match[4] ?? 'single' };
    }
    return out;
}

/** The value of the sides given, in Word's order; null for none. */
export function writeOwnLines(lines: Partial<Record<string, OwnLine>>): string | null {
    const parts = ['top', 'right', 'bottom', 'left', 'insideH', 'insideV']
        .filter(side => lines[side] !== undefined)
        .map(side => {
            const line = lines[side]!;
            return line.eighths === 0 ? `${side}:0` : `${side}:${line.eighths}:${line.color}:${line.kind}`;
        });
    return parts.length === 0 ? null : parts.join(' ');
}

/** The sides a preset gives a cell at this place of the selected rectangle. */
export function sidesFor(preset: BorderPreset, edge: Readonly<Record<Side, boolean>>): Side[] {
    switch (preset) {
        case 'all': case 'none': return [...SIDES];
        case 'outside': return SIDES.filter(side => edge[side]);
        case 'inside': return SIDES.filter(side => !edge[side]);
        default: return edge[preset] ? [preset] : [];
    }
}

/** The cells a press acts on, each with its place in the selected rectangle: the cell selection, else the caret's cell. */
function selectedCells(editor: Editor): { pos: number; node: PmNode; edge: Record<Side, boolean> }[] {
    const { state } = editor;
    const selection = state.selection;
    const $cell = selection instanceof CellSelection ? selection.$anchorCell : (() => {
        const $from = selection.$from;
        for (let depth = $from.depth; depth > 0; depth--) {
            const name = $from.node(depth).type.name;
            if (name === 'tableCell' || name === 'tableHeader') return state.doc.resolve($from.before(depth));
        }
        return null;
    })();
    if ($cell === null) return [];
    const table = $cell.node(-1);
    const start = $cell.start(-1);
    const map = TableMap.get(table);
    const rect = selection instanceof CellSelection
        ? map.rectBetween(selection.$anchorCell.pos - start, selection.$headCell.pos - start)
        : map.findCell($cell.pos - start);
    const cells: { pos: number; node: PmNode; edge: Record<Side, boolean> }[] = [];
    const seen = new Set<number>();
    for (let row = rect.top; row < rect.bottom; row++) {
        for (let col = rect.left; col < rect.right; col++) {
            const offset = map.map[row * map.width + col];
            if (seen.has(offset)) continue;
            seen.add(offset);
            const box = map.findCell(offset);
            cells.push({
                pos: start + offset, node: table.nodeAt(offset)!,
                edge: { top: box.top <= rect.top, bottom: box.bottom >= rect.bottom, left: box.left <= rect.left, right: box.right >= rect.right },
            });
        }
    }
    return cells;
}

/**
 * Sets the borders of the selected cells as a preset says: all their sides, the rectangle's outside, its inside, one
 * side of it, or none (an explicit none on every side, which hides the style's lines too). The sides a press does not
 * name keep what they had.
 */
export function setCellBorders(editor: Editor, preset: BorderPreset, line: Omit<OwnLine, 'eighths'> & { eighths?: number } = { color: 'auto', kind: 'single' }): boolean {
    const cells = selectedCells(editor);
    if (cells.length === 0) return false;
    const eighths = preset === 'none' ? 0 : Math.min(96, Math.max(2, line.eighths ?? 4));
    const tr = editor.state.tr;
    for (const cell of cells) {
        const own = { ...(readOwnLines(cell.node.attrs['cellLines'] as string | null) ?? {}) };
        for (const side of sidesFor(preset, cell.edge)) own[side] = { eighths, color: line.color, kind: line.kind };
        tr.setNodeMarkup(cell.pos, undefined, { ...cell.node.attrs, cellLines: writeOwnLines(own) });
    }
    editor.view.dispatch(tr);
    return true;
}

/** Gives the selected cells a fill colour (RRGGBB), or none: then they show the style's. */
export function setCellShading(editor: Editor, color: string | null): boolean {
    if (color !== null && !/^[0-9A-Fa-f]{6}$/.test(color)) return false;
    const cells = selectedCells(editor);
    if (cells.length === 0) return false;
    const tr = editor.state.tr;
    for (const cell of cells) tr.setNodeMarkup(cell.pos, undefined, { ...cell.node.attrs, shading: color === null ? null : color.toUpperCase() });
    editor.view.dispatch(tr);
    return true;
}

/** The attributes that keep a cell's own borders, its shading and the place of its text while the document is open, and write them back. */
export const cellOwnFormatAttributes = () => ({
    cellLines: {
        default: null as string | null,
        parseHTML: (element: HTMLElement): string | null => element.getAttribute(CELL_OWN_LINES_ATTRIBUTE),
        renderHTML: (attrs: Record<string, unknown>): Record<string, string> =>
            typeof attrs['cellLines'] === 'string' ? { [CELL_OWN_LINES_ATTRIBUTE]: attrs['cellLines'] } : {},
    },
    shading: {
        default: null as string | null,
        parseHTML: (element: HTMLElement): string | null => {
            const value = element.getAttribute(CELL_SHADING_ATTRIBUTE);
            return value !== null && /^[0-9A-Fa-f]{6}$/.test(value) ? value : null;
        },
        renderHTML: (attrs: Record<string, unknown>): Record<string, string> =>
            typeof attrs['shading'] === 'string' ? { [CELL_SHADING_ATTRIBUTE]: attrs['shading'] } : {},
    },
    stands: {
        default: null as string | null,
        parseHTML: (element: HTMLElement): string | null => {
            const value = element.getAttribute(CELL_STANDS_ATTRIBUTE);
            return value === 'center' || value === 'bottom' ? value : null;
        },
        renderHTML: (attrs: Record<string, unknown>): Record<string, string> =>
            typeof attrs['stands'] === 'string' ? { [CELL_STANDS_ATTRIBUTE]: attrs['stands'] } : {},
    },
});
