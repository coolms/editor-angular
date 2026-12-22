import { TableRow } from '@tiptap/extension-table-row';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type NodeViewConstructor } from '@tiptap/pm/view';
import { DOMSerializer, type Node as PmNode } from '@tiptap/pm/model';

/**
 * A table row that can carry a height.
 *
 * The stock `@tiptap/extension-table-row` has no attributes at all; this adds
 * one, `height`, in POINTS -- the unit Word states `w:trHeight` in and the unit
 * the toolbar speaks, so the number an author types is the number the file
 * stores with no conversion in between to get wrong.
 *
 * ## Why `data-height` and not `style="height:..."`
 *
 * The same reason {@link ./table-cell} uses a class for alignment: the
 * server-side `HtmlProfileSanitizer` deliberately allows no `style` attribute
 * anywhere in the table family, because it would reopen CSS injection. Unlike
 * alignment there is no small set of values to map onto classes -- a height is a
 * number -- so it goes in a `data-` attribute, which is inert.
 *
 *  A sanitised surface does not carry it. `<tr>` is whitelisted with NO
 * attributes, so a table pasted into a page body keeps its rows and loses their
 * heights. That is deliberate and already the rule for column widths: a
 * `w:trHeight` is a fact about a PRINTED page and means nothing in a web
 * layout, where the row is as tall as its content whatever the file says.
 * Documents do not pass through that sanitizer, which is where the attribute
 * has to survive and does.
 */
/** The attribute a repeating header row carries. Mirrors `TableMapper::ROW_REPEAT_ATTRIBUTE`. */
export const REPEAT_HEADER_ATTRIBUTE = 'data-repeat-header';

/** How a row's height is meant (`w:hRule`), beside `data-height`; absent, the height is a floor. */
export const ROW_RULE_ATTRIBUTE = 'data-row-rule';

/** `exact` keeps the row at its height whatever it holds; `auto` sizes it to its content and ignores the height. */
export type RowRule = 'exact' | 'auto';

/** The height a row is drawn and laid out with, in points, and whether it is exact; null where its content decides. */
export function statedRowHeight(row: PmNode): { readonly points: number; readonly exact: boolean } | null {
    const height: unknown = row.attrs['height'];
    const rule: unknown = row.attrs['heightRule'];
    return typeof height === 'number' && height > 0 && rule !== 'auto' ? { points: height, exact: rule === 'exact' } : null;
}

/** The cells no row may grow for: every row such a cell covers is exact. By their place in the table, from its start. */
function exactCells(table: PmNode): { readonly cell: PmNode; readonly at: number }[] {
    const exact: boolean[] = [];
    table.forEach((row) => exact.push(statedRowHeight(row)?.exact === true));
    const found: { cell: PmNode; at: number }[] = [];
    table.forEach((row, rowAt, index) => row.forEach((cell, cellAt) => {
        const covered = exact.slice(index, index + Number(cell.attrs['rowspan'] ?? 1));
        if (covered.every(Boolean)) found.push({ cell, at: rowAt + 1 + cellAt });
    }));
    return found;
}

const isExact = (decorations: readonly Decoration[]): boolean =>
    decorations.some((decoration) => (decoration.spec as { exactCell?: boolean }).exactCell === true);

/**
 * A cell; one no row may grow for has its content in a box that adds nothing to its row and is cut at its foot, since
 * the browser grows a row to what its cells hold, whatever height is set on it. A cell that starts or stops being one
 * is drawn anew: the row that changed may be the one below it, which the cell reaches into.
 */
const cellView: NodeViewConstructor = (node, _view, _getPos, decorations) => {
    const exact = isExact(decorations);
    const { dom, contentDOM } = DOMSerializer.renderSpec(document, node.type.spec.toDOM?.(node) ?? ['td', 0]);
    const update = (next: PmNode, now: readonly Decoration[]): boolean => next.sameMarkup(node) && isExact(now) === exact;
    if (!exact || contentDOM === undefined) return { dom, contentDOM, update };
    const box = document.createElement('div');
    box.className = 'cms-exact-cell';
    box.style.cssText = 'position: absolute; inset: 0; padding: inherit; overflow: visible clip;';
    contentDOM.append(box);
    return { dom, contentDOM: box, update };
};

/**
 * A row's stated height, drawn: the browser draws the row at least that tall, as Word draws an at-least height and as
 * the layout engine counts it (see flow-blocks). Without it the engine counted a dessert.docx row at 24px while the
 * browser drew it at 19.7px, every table came out short, and what was anchored below it rode up.
 *
 * A decoration and not the rendered attribute, so the drawing never reaches the saved HTML: a CSS height on a table
 * row is a floor, and text taller than it still makes the row taller.
 */
export function rowHeightDecorations(doc: PmNode): DecorationSet {
    const drawn: Decoration[] = [];
    doc.descendants((node, pos) => {
        if (node.type.name === 'table') {
            for (const { cell, at } of exactCells(node)) {
                drawn.push(Decoration.node(pos + 1 + at, pos + 1 + at + cell.nodeSize, { style: 'position: relative' }, { exactCell: true }));
            }
        }
        if (node.type.name !== 'tableRow') return !node.isTextblock;
        const height = statedRowHeight(node);
        if (height !== null) {
            drawn.push(Decoration.node(pos, pos + node.nodeSize, { style: `height: ${height.points}pt` }));
        }
        return true;
    });
    return DecorationSet.create(doc, drawn);
}

export function rowHeightPlugin(): Plugin<DecorationSet> {
    return new Plugin<DecorationSet>({
        state: {
            init: (_, state) => rowHeightDecorations(state.doc),
            apply: (tr, drawn) => (tr.docChanged ? rowHeightDecorations(tr.doc) : drawn),
        },
        props: {
            decorations(state) {
                return this.getState(state);
            },
            nodeViews: { tableCell: cellView, tableHeader: cellView },
        },
    });
}

export const CmsTableRow = TableRow.extend({
    addProseMirrorPlugins() {
        return [...(this.parent?.() ?? []), rowHeightPlugin()];
    },

    addAttributes() {
        return {
            ...this.parent?.(),
            /**
             * `w:tblHeader` -- "repeat this row at the top of every page"
             *.
             *
             *  A row ATTRIBUTE and not a `<thead>`, because ProseMirror's
             * table schema has no thead node: it serialises rows straight into
             * a `<tbody>`, so a `<thead>` would parse and then vanish on the way
             * back out, taking the setting with it on the first save.
             *
             *  And a BOOLEAN attribute -- its presence is the fact. Rendering
             * `="true"` would work until the serializer normalised it, and a
             * reader comparing values would then find `""` and read it as off.
             *
             * Separate from whether the row's cells are `<th>`: a header row
             * need not repeat, and Word does not make one repeat until asked.
             */
            repeatHeader: {
                default: false,
                keepOnSplit: false,
                parseHTML: (element: HTMLElement): boolean => element.hasAttribute(REPEAT_HEADER_ATTRIBUTE),
                renderHTML: (attrs: Record<string, unknown>): Record<string, string> =>
                    (true === attrs['repeatHeader'] ? { [REPEAT_HEADER_ATTRIBUTE]: '' } : {}),
            },
            heightRule: {
                default: null as RowRule | null,
                parseHTML: (element: HTMLElement): RowRule | null => {
                    const rule = element.getAttribute(ROW_RULE_ATTRIBUTE);
                    return rule === 'exact' || rule === 'auto' ? rule : null;
                },
                renderHTML: (attrs: Record<string, unknown>): Record<string, string> =>
                    (typeof attrs['heightRule'] === 'string' ? { [ROW_RULE_ATTRIBUTE]: attrs['heightRule'] } : {}),
            },
            height: {
                default: null as number | null,
                parseHTML: (element: HTMLElement): number | null => {
                    const raw = Number.parseFloat(element.getAttribute('data-height') ?? '');

                    // Positive only. Zero or a negative would render as a row
                    // nobody can see or click into, and a document carrying one
                    // is better read as "unstated" than propagated into a file.
                    return Number.isFinite(raw) && raw > 0 ? raw : null;
                },
                renderHTML: (attrs: Record<string, unknown>): Record<string, string> => {
                    const height = attrs['height'];

                    return 'number' === typeof height && height > 0
                        ? { 'data-height': String(height) }
                        : {};
                },
            },
        };
    },
});
