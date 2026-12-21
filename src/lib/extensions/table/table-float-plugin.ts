import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PmNode } from '@tiptap/pm/model';
import { floatStyle, readTableFloat, type FloatPage } from './table-float';

/** The page the floats are drawn on, set by the paged editor with each layout; none in an editor without pages. */
export const tableFloatPageKey = new PluginKey<FloatPage | null>('coolmsTableFloatPage');

/** Twips in a CSS pixel. */
const TWIPS_PER_PX = 15;

/** A table's width as drawn: its own width from its file, else its columns' widths. */
export function tableWidthPx(table: PmNode): number {
    const stated = table.attrs['widthTwips'];
    if (typeof stated === 'number' && stated > 0) return stated / TWIPS_PER_PX;
    let widest = 0;
    table.forEach((row) => {
        let width = 0;
        row.forEach((cell) => {
            const widths = cell.attrs['colwidth'];
            width += Array.isArray(widths) ? widths.reduce((sum: number, w: unknown) => sum + (typeof w === 'number' ? w : 0), 0) : 0;
        });
        widest = Math.max(widest, width);
    });
    return widest;
}

/** Whether a node is a table its file places apart from the text. */
export function isFloatingTable(node: PmNode): boolean {
    return node.type.name === 'table' && readTableFloat(node.attrs['float']) !== null;
}

/**
 * A floating table from a Word file is drawn beside the text, as its file places it, once the page is known; an editor
 * without pages draws it in the text.
 */
export function tableFloatPlugin(): Plugin<FloatPage | null> {
    return new Plugin<FloatPage | null>({
        key: tableFloatPageKey,
        state: {
            init: () => null,
            apply: (tr, current) => (tr.getMeta(tableFloatPageKey) as FloatPage | null | undefined) ?? current,
        },
        props: {
            decorations(state) {
                const page = tableFloatPageKey.getState(state);
                if (page === null || page === undefined) return DecorationSet.empty;
                const drawn: Decoration[] = [];
                state.doc.forEach((node, offset) => {
                    const float = node.type.name === 'table' ? readTableFloat(node.attrs['float']) : null;
                    if (float === null) return;
                    drawn.push(Decoration.node(offset, offset + node.nodeSize, {
                        style: floatStyle(float, tableWidthPx(node), page, page.downPx?.[offset]),
                        'data-floating': '',
                    }));
                });
                for (const [at, dropPx] of Object.entries(page.dropAt ?? {})) {
                    const pos = Number(at);
                    const node = state.doc.nodeAt(pos);
                    if (node !== null && node.isBlock) {
                        drawn.push(Decoration.node(pos, pos + node.nodeSize, { style: `padding-top: ${Math.round(dropPx * 100) / 100}px` }));
                    }
                }
                return DecorationSet.create(state.doc, drawn);
            },
        },
    });
}
