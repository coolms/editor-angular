import type { Node as PmNode } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { paragraphSpacing, spacingLook } from '../paragraph-format/paragraph-spacing';
import { cellLineEighths, cellLinesStyle, drawnLine } from './table-lines';
import { readOwnLines, SIDES, type OwnLine, type Side } from './cell-borders';

/** Word's cell margins where the file says nothing: none above and below, 108 twips (0.19 cm) at the sides. */
export const WORD_CELL_MARGIN_TWIPS = { vertical: 0, horizontal: 108 } as const;

/** Whether a table comes from a file: it states one of its own facts, or one of its cells does. */
export function isFromFile(table: PmNode): boolean {
    const a = table.attrs;
    if (['widthTwips', 'borderEighths', 'cellMarginTwips', 'cellMarginHorizontalTwips'].some((k) => typeof a[k] === 'number')) return true;
    let lines = false;
    table.descendants((n) => { if (['lines', 'cellLines', 'shading', 'stands'].some((k) => typeof n.attrs[k] === 'string')) lines = true; return !lines; });
    return lines;
}

/** Whether a cell's own lines draw anything at all. */
const drawsAnOwnLine = (value: unknown): boolean => Object.values(readOwnLines(value as string | null) ?? {}).some((line) => (line?.eighths ?? 0) > 0);

const OWN_KINDS: Readonly<Record<string, string>> = { double: 'double', dashed: 'dashed', dotted: 'dotted', dashSmallGap: 'dashed' };

/** The width of a cell's own line: thick reads as 1.5 pt at the least. */
const ownEighths = (line: OwnLine): number => (line.kind === 'thick' && line.eighths > 0 ? Math.max(12, line.eighths) : line.eighths);

/** The style of a cell's own sides: each side it states, its width (thick reads as 1.5 pt at the least), or none. */
function ownLinesStyle(value: unknown): string | null {
    const own = readOwnLines(value as string | null);
    if (own === null) return null;
    return SIDES.filter((side) => own[side] !== undefined).map((side) => {
        const line = own[side]!;
        if (line.eighths === 0) return `border-${side}: none`;
        return `border-${side}: max(1px, ${ownEighths(line) / 8}pt) ${OWN_KINDS[line.kind] ?? 'solid'} ${line.color.toLowerCase() === 'auto' ? 'black' : '#' + line.color}`;
    }).join('; ') || null;
}

/** Whether a cell's stated lines draw anything at all. */
const drawsALine = (lines: unknown): boolean => typeof lines === 'string' && lines.trim().split(/\s+/).some((side) => Number(side.split(':')[1]) > 0);

/** How wide a cell's line is on one side, in points: the cell's own, else the one the server resolved, else the table's. */
function linePt(table: PmNode, cell: PmNode, side: Side): number {
    const own = readOwnLines(cell.attrs['cellLines'] as string | null)?.[side];
    if (own !== undefined) return ownEighths(own) / 8;
    const stated = typeof cell.attrs['lines'] === 'string' ? cellLineEighths(cell.attrs['lines']) : null;
    if (stated !== null) return stated[side] / 8;
    return typeof table.attrs['borderEighths'] === 'number' ? table.attrs['borderEighths'] / 8 : 0;
}

const rules = new WeakMap<PmNode, readonly number[]>();

/**
 * The line above each row of a table from a file, in points: the widest that its cells state above or the row before it
 * below. Word gives a line room of its own between two rows, over the height a row states; the browser draws it inside
 * that height. A table written here has none: its look is the editor's.
 */
export function rulesAboveRows(table: PmNode): readonly number[] {
    const known = rules.get(table);
    if (known !== undefined) return known;
    const above: number[] = [];
    if (isFromFile(table)) {
        table.forEach((row, _offset, index) => {
            let widest = 0;
            row.forEach((cell) => { widest = Math.max(widest, linePt(table, cell, 'top')); });
            if (index > 0) table.child(index - 1).forEach((cell) => { widest = Math.max(widest, linePt(table, cell, 'bottom')); });
            above.push(widest);
        });
    }
    rules.set(table, above);
    return above;
}

/**
 * The room a side of a cell leaves beside its text. OnlyOffice counts a margin from the middle of the line, so the line
 * takes nothing from the text; the browser takes half the line it draws out of the cell. That half comes off the margin.
 */
function sidePadding(table: PmNode, row: PmNode, index: number, side: 'left' | 'right', marginPt: number): string {
    const beside = side === 'left' ? index - 1 : index + 1;
    const line = Math.max(linePt(table, row.child(index), side),
        beside < 0 || beside >= row.childCount ? 0 : linePt(table, row.child(beside), side === 'left' ? 'right' : 'left'));
    return line > 0 ? `max(0pt, ${marginPt}pt + ${drawnLine(line)} / -2)` : `${marginPt}pt`;
}

/**
 * What comes off the space below the last paragraph of a cell: half of what the lines above and below its row are drawn
 * wider than the file says, less than nothing where they are drawn thinner. The browser makes a row as tall as its text
 * and the lines it draws, Word as its text and the lines of the file: seven points between two screens in a table of 23 rows.
 */
function lessBelow(table: PmNode, rowIndex: number, cell: PmNode): string | null {
    const above = rulesAboveRows(table);
    const lines = [above[rowIndex] ?? 0, above[rowIndex + 1] ?? linePt(table, cell, 'bottom')].filter((line) => line > 0);

    return lines.length === 0 ? null : `(${lines.map((line) => `${drawnLine(line)} - ${line}pt`).join(' + ')}) / 2`;
}

/**
 * A table from a file looks as its file says, while it is read and while it is edited: its cells' margins, their own
 * lines, and the spacing of the paragraphs in them. The dashed guide lines stay only on a table that has no line at all.
 * A table written in the editor keeps the editor's look.
 */
export function tableFromFilePlugin(): Plugin {
    return new Plugin({
        props: {
            decorations: (state) => {
                const drawn: Decoration[] = [];
                state.doc.descendants((table, tablePos) => {
                    if (table.type.name !== 'table') return true;
                    if (!isFromFile(table)) return false;
                    // A table from a file has no space of its own, as in Word (its paragraphs' spacing does that work) and
                    // as the layout counts it; the editor's .5em/.75em drew it 19px taller than counted, a drift that
                    // put the last rows of a page past its bottom margin. The mark is drawn, never saved.
                    drawn.push(Decoration.node(tablePos, tablePos + table.nodeSize, { 'data-from-file': '' }));
                    const vertical = typeof table.attrs['cellMarginTwips'] === 'number' ? table.attrs['cellMarginTwips'] : WORD_CELL_MARGIN_TWIPS.vertical;
                    const horizontal = typeof table.attrs['cellMarginHorizontalTwips'] === 'number'
                        ? table.attrs['cellMarginHorizontalTwips'] : WORD_CELL_MARGIN_TWIPS.horizontal;
                    const eighths = typeof table.attrs['borderEighths'] === 'number' ? table.attrs['borderEighths'] : 0;
                    const colour = typeof table.attrs['borderColor'] === 'string' && table.attrs['borderColor'] !== '' ? '#' + table.attrs['borderColor'].replace('#', '') : 'black';
                    // A cell that states no lines of its own in a table that has lines: the table's own line, or none.
                    const unstated = eighths > 0 ? `border: max(1px, ${eighths / 8}pt) solid ${colour}` : 'border: none';
                    let lined = eighths > 0;
                    table.descendants((n) => { if (drawsALine(n.attrs['lines']) || drawsAnOwnLine(n.attrs['cellLines'])) lined = true; return !lined; });
                    // The last paragraph of each cell, by its position, and what its space below is drawn less by.
                    const lastOfCells = new Map<number, string>();
                    if (lined) {
                        table.forEach((row, rowOffset, rowIndex) => row.forEach((cell, cellOffset) => {
                            const less = lessBelow(table, rowIndex, cell);
                            const end = tablePos + 1 + rowOffset + 1 + cellOffset + cell.nodeSize - 1;
                            if (less !== null && cell.lastChild !== null) lastOfCells.set(end - cell.lastChild.nodeSize, less);
                        }));
                    }
                    table.descendants((node, pos, parent, index) => {
                        const at = tablePos + 1 + pos;
                        if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') {
                            const lines = typeof node.attrs['lines'] === 'string' ? cellLinesStyle(node.attrs['lines']) : null;
                            // In a table with no line at all the guide lines stay, also over cells that state four sides of none.
                            // The cell's own sides (set here or in the file) stand over what the server resolved, side by side.
                            const own = ownLinesStyle(node.attrs['cellLines']);
                            const look = lined ? [lines ?? unstated, own].filter((s) => s !== null && s !== '').join('; ') : null;
                            const [right, left] = lined && parent !== null
                                ? (['right', 'left'] as const).map((side) => sidePadding(table, parent, index, side, horizontal / 20))
                                : [`${horizontal / 20}pt`, `${horizontal / 20}pt`];
                            const padding = `padding: ${vertical / 20}pt ${right} ${vertical / 20}pt ${left}`;
                            const fill = typeof node.attrs['shading'] === 'string' ? `background-color: #${node.attrs['shading']}` : null;
                            const stands = node.attrs['stands'] === 'center' ? 'vertical-align: middle' : node.attrs['stands'] === 'bottom' ? 'vertical-align: bottom' : null;
                            drawn.push(Decoration.node(at, at + node.nodeSize, { style: [padding, look, fill, stands].filter((s) => s !== null && s !== '').join('; ') }));
                            return true;
                        }
                        if (node.type.name === 'paragraph' && parent !== null && (parent.type.name === 'tableCell' || parent.type.name === 'tableHeader')) {
                            const spacing = paragraphSpacing(node);
                            const less = lastOfCells.get(at);
                            const look = spacingLook(spacing, spacing?.after === undefined || less === undefined
                                ? [] : [`margin-bottom: calc(${spacing.after / 20}pt + ${less} * -1)`]);
                            if (look !== null) drawn.push(Decoration.node(at, at + node.nodeSize, look));
                            return false;
                        }
                        return true;
                    });
                    return false;
                });
                return DecorationSet.create(state.doc, drawn);
            },
        },
    });
}
