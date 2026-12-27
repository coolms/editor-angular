import { TableRow } from '@tiptap/extension-table-row';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PmNode } from '@tiptap/pm/model';
import { rulesAboveRows } from './table-from-file';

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

/** How a row's height is meant, beside `data-height`, and the mark of a row that is not broken across pages: as the server writes them. */
export const ROW_RULE_ATTRIBUTE = 'data-row-rule';
export const CANT_SPLIT_ATTRIBUTE = 'data-cant-split';
export type RowRule = 'exact' | 'auto';

/**
 * A row's stated height, drawn: the browser draws the row at least that tall, as Word draws an at-least height and as
 * the layout engine counts it (see flow-blocks). Without it the engine counted a dessert.docx row at 24px while the
 * browser drew it at 19.7px, every table came out short, and what was anchored below it rode up.
 *
 * In a table from a file the line above the row comes on top of the height the row states, as in Word: the browser draws
 * the line inside the height it is given. The attribute keeps what the file states.
 *
 * A decoration and not the rendered attribute, so the drawing never reaches the saved HTML: a CSS height on a table
 * row is a floor, and text taller than it still makes the row taller.
 */
export function rowHeightDecorations(doc: PmNode): DecorationSet {
    const drawn: Decoration[] = [];
    doc.descendants((node, pos, parent, index) => {
        if (node.type.name !== 'tableRow') return !node.isTextblock;
        const height = node.attrs['height'];
        if (typeof height === 'number' && height > 0) {
            const rule = parent?.type.name === 'table' ? rulesAboveRows(parent)[index] ?? 0 : 0;
            drawn.push(Decoration.node(pos, pos + node.nodeSize, { style: `height: ${height + rule}pt` }));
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
            /**
             * How the height is meant (`w:hRule`): `exact` whatever the row holds, `auto` sized to its content whatever the
             * height says; none, the height is a floor. Kept and written back; every row is drawn with its height as a floor.
             */
            heightRule: {
                default: null as RowRule | null,
                parseHTML: (element: HTMLElement): RowRule | null => {
                    const rule = element.getAttribute(ROW_RULE_ATTRIBUTE);
                    return rule === 'exact' || rule === 'auto' ? rule : null;
                },
                renderHTML: (attrs: Record<string, unknown>): Record<string, string> =>
                    (typeof attrs['heightRule'] === 'string' ? { [ROW_RULE_ATTRIBUTE]: attrs['heightRule'] } : {}),
            },
            /** The row goes to the next page whole rather than break across it (`w:cantSplit`). Kept and written back. */
            cantSplit: {
                default: false,
                parseHTML: (element: HTMLElement): boolean => element.hasAttribute(CANT_SPLIT_ATTRIBUTE),
                renderHTML: (attrs: Record<string, unknown>): Record<string, string> =>
                    (true === attrs['cantSplit'] ? { [CANT_SPLIT_ATTRIBUTE]: '' } : {}),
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
