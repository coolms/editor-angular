import type { EditorToolbarNodeManifest } from './editor.types';

/**
 * One cluster the toolbar draws, in the order it draws them.
 *
 * ## Why the font pickers are a SLOT rather than a contributor
 *
 * The reported complaint was "font tools, then forms and media, then
 * font tools again". It was accurate, and the cause was a level below the
 * ordering: the font family, size and colour controls were hard-coded in the
 * template AFTER the loop over contributed groups, so no `group`/`priority` in
 * any manifest could ever move them next to Bold and Italic. They were not late
 * in the order; they were outside it.
 *
 * Making them contributors proper is the tidier-sounding fix and is NOT what
 * this is: the manifest describes an icon button bound to an action id, and a
 * font family is a `<select>`, a size is a number input, a colour is
 * `<input type=color>`. Teaching the contribution model about control KINDS is
 * a real slice with a wire format to agree, and it buys nothing until someone
 * outside this component needs to contribute a select.
 *
 * So the editor's own clusters take part in the ORDERING without taking part in
 * the contribution model: one list, built here, holding both. That is also the
 * seam a future drag-to-reorder would reorder -- it can sort slots without
 * caring which kind each one is.
 */
export type ToolbarSlot =
    | { readonly key: string; readonly kind: 'nodes'; readonly nodes: ReadonlyArray<EditorToolbarNodeManifest> }
    | { readonly key: string; readonly kind: 'font' };

/** An editor narrower than this many pixels draws its toolbar as one row with a menu: a phone, held either way up. */
export const NARROW_PX = 640;

/** One button of the row, and what the row keeps for its own edges, in pixels. */
const BUTTON_PX = 40;
const EDGES_PX = 8;

/** The buttons used most, first: those of them a profile has lead the row, and the profile's own order follows. */
const MOST_USED: readonly string[] = [
    'format:bold', 'format:italic', 'format:underline', 'block:bulletList', 'block:orderedList', 'format:link',
    'block:h1', 'block:h2', 'media:insert', 'block:table',
];

const nodesOf = (slots: readonly ToolbarSlot[]): EditorToolbarNodeManifest[] =>
    slots.flatMap(slot => (slot.kind === 'nodes' ? slot.nodes : []));

/**
 * The buttons one row of this width holds: all of them where they fit and nothing else needs the menu, else as many as
 * fit beside the menu's own button, the most used first.
 */
export function rowOf(slots: readonly ToolbarSlot[], width: number): EditorToolbarNodeManifest[] {
    const nodes = nodesOf(slots);
    const places = Math.max(0, Math.floor((width - EDGES_PX) / BUTTON_PX));
    if (nodes.length <= places && slots.every(slot => slot.kind === 'nodes')) return nodes;
    const rank = (node: EditorToolbarNodeManifest): number => {
        const at = MOST_USED.indexOf(node.id);
        return at < 0 ? MOST_USED.length : at;
    };
    // The sort is stable: buttons of the same rank stay in the profile's order.
    return [...nodes].sort((a, b) => rank(a) - rank(b)).slice(0, Math.max(0, places - 1));
}

/** What the row does not hold, in the toolbar's own order; a group left without buttons is gone. */
export function restOf(slots: readonly ToolbarSlot[], row: readonly EditorToolbarNodeManifest[]): ToolbarSlot[] {
    const held = new Set(row.map(node => node.id));
    return slots.flatMap((slot): ToolbarSlot[] => {
        if (slot.kind !== 'nodes') return [slot];
        const nodes = slot.nodes.filter(node => !held.has(node.id));
        return nodes.length === 0 ? [] : [{ ...slot, nodes }];
    });
}
