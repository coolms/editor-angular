import type { Node as PmNode } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { cellLinesStyle } from './table-lines';
import { readOwnLines, SIDES } from './cell-borders';

/** A paragraph's spacing in a cell as it shows after the style chain (`data-shown-spacing`, never saved): `before:0 after:160 line:259:auto` (twips; auto in 240ths). */
export const PARAGRAPH_SPACING_ATTRIBUTE = 'data-shown-spacing';

/** Word's cell margins where the file says nothing: none above and below, 108 twips (0.19 cm) at the sides. */
export const WORD_CELL_MARGIN_TWIPS = { vertical: 0, horizontal: 108 } as const;

/** The style of a paragraph's spacing, or null where the value is not one this reads. */
export function paragraphSpacingStyle(value: string): string | null {
    const match = /^before:(\d{1,5}) after:(\d{1,5})(?: line:(\d{1,5}):(auto|exact|atLeast))?$/.exec(value.trim());
    if (match === null) return null;
    const drawn = [`margin-top: ${Number(match[1]) / 20}pt`, `margin-bottom: ${Number(match[2]) / 20}pt`];
    if (match[3] !== undefined) {
        const line = Number(match[3]);
        drawn.push(match[4] === 'auto'
            ? `line-height: ${Math.round((line / 240) * 1000) / 1000}`
            : match[4] === 'exact' ? `line-height: ${line / 20}pt` : `line-height: max(1.15em, ${line / 20}pt)`);
    }
    return drawn.join('; ');
}

/** The attribute that holds a paragraph's spacing while a document is open; for drawing alone, never written back. */
export const paragraphSpacingAttribute = () => ({
    shownSpacing: {
        default: null as string | null,
        parseHTML: (element: HTMLElement): string | null => element.getAttribute(PARAGRAPH_SPACING_ATTRIBUTE),
        renderHTML: (): Record<string, string> => ({}),
    },
});

/** Whether a table comes from a file: it states one of its own facts, or one of its cells states its lines. */
function isFromFile(table: PmNode): boolean {
    const a = table.attrs;
    if (['widthTwips', 'borderEighths', 'cellMarginTwips', 'cellMarginHorizontalTwips'].some((k) => typeof a[k] === 'number')) return true;
    let lines = false;
    table.descendants((n) => { if (typeof n.attrs['lines'] === 'string' || typeof n.attrs['cellLines'] === 'string' || typeof n.attrs['shading'] === 'string') lines = true; return !lines; });
    return lines;
}

/** Whether a cell's own lines draw anything at all. */
const drawsAnOwnLine = (value: unknown): boolean => Object.values(readOwnLines(value as string | null) ?? {}).some((line) => (line?.eighths ?? 0) > 0);

const OWN_KINDS: Readonly<Record<string, string>> = { double: 'double', dashed: 'dashed', dotted: 'dotted', dashSmallGap: 'dashed' };

/** The style of a cell's own sides: each side it states, its width (thick reads as 1.5 pt at the least), or none. */
function ownLinesStyle(value: unknown): string | null {
    const own = readOwnLines(value as string | null);
    if (own === null) return null;
    return SIDES.filter((side) => own[side] !== undefined).map((side) => {
        const line = own[side]!;
        if (line.eighths === 0) return `border-${side}: none`;
        const width = line.kind === 'thick' ? Math.max(12, line.eighths) : line.eighths;
        return `border-${side}: max(1px, ${width / 8}pt) ${OWN_KINDS[line.kind] ?? 'solid'} ${line.color.toLowerCase() === 'auto' ? 'black' : '#' + line.color}`;
    }).join('; ') || null;
}

/** Whether a cell's stated lines draw anything at all. */
const drawsALine = (lines: unknown): boolean => typeof lines === 'string' && lines.trim().split(/\s+/).some((side) => Number(side.split(':')[1]) > 0);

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
                    const padding = `padding: ${vertical / 20}pt ${horizontal / 20}pt`;
                    const eighths = typeof table.attrs['borderEighths'] === 'number' ? table.attrs['borderEighths'] : 0;
                    const colour = typeof table.attrs['borderColor'] === 'string' && table.attrs['borderColor'] !== '' ? '#' + table.attrs['borderColor'].replace('#', '') : 'black';
                    // A cell that states no lines of its own in a table that has lines: the table's own line, or none.
                    const unstated = eighths > 0 ? `border: max(1px, ${eighths / 8}pt) solid ${colour}` : 'border: none';
                    let lined = eighths > 0;
                    table.descendants((n) => { if (drawsALine(n.attrs['lines']) || drawsAnOwnLine(n.attrs['cellLines'])) lined = true; return !lined; });
                    table.descendants((node, pos, parent) => {
                        const at = tablePos + 1 + pos;
                        if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') {
                            const lines = typeof node.attrs['lines'] === 'string' ? cellLinesStyle(node.attrs['lines']) : null;
                            // In a table with no line at all the guide lines stay, also over cells that state four sides of none.
                            // The cell's own sides (set here or in the file) stand over what the server resolved, side by side.
                            const own = ownLinesStyle(node.attrs['cellLines']);
                            const look = lined ? [lines ?? unstated, own].filter((s) => s !== null && s !== '').join('; ') : null;
                            const fill = typeof node.attrs['shading'] === 'string' ? `background-color: #${node.attrs['shading']}` : null;
                            drawn.push(Decoration.node(at, at + node.nodeSize, { style: [padding, look, fill].filter((s) => s !== null && s !== '').join('; ') }));
                            return true;
                        }
                        if (node.type.name === 'paragraph' && parent !== null && (parent.type.name === 'tableCell' || parent.type.name === 'tableHeader')) {
                            const spacing = typeof node.attrs['shownSpacing'] === 'string' ? paragraphSpacingStyle(node.attrs['shownSpacing']) : null;
                            if (spacing !== null) drawn.push(Decoration.node(at, at + node.nodeSize, { style: spacing }));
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
