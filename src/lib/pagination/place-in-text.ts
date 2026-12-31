import type { EditorView } from '@tiptap/pm/view';

/**
 * Where in a text the desk stands: the block at its upper edge, how far that edge is into the block, how far the desk is
 * scrolled across, and the zoom, in per cent or fitted to the pane. Pixels are those of the page at full size, so a place
 * holds at another zoom and in another window. Whole numbers all of them.
 */
export interface PlaceInText {
    readonly block?: number;
    readonly into?: number;
    readonly left?: number;
    readonly zoom?: number | 'fit';
}

/** Where every block of the text begins, in the order of the document. */
function blocksOf(view: EditorView): number[] {
    const at: number[] = [];
    view.state.doc.forEach((_node, offset) => { at.push(offset); });
    return at;
}

/** The height in the window a block is drawn at; null for one that is not drawn. */
function topOf(view: EditorView, at: number): number | null {
    const drawn = view.nodeDOM(at);
    return drawn instanceof HTMLElement ? drawn.getBoundingClientRect().top : null;
}

/**
 * The block at height `y` of the window on a page drawn at `zoom`, and how far into it that is. A block beside others, as a
 * floating table, may be named in place of its neighbour: any that begins above `y` leads back to the same height.
 */
export function blockAt(view: EditorView, y: number, zoom: number): { block: number; into: number } {
    const blocks = blocksOf(view);
    const into = (block: number): number => Math.round((y - (topOf(view, blocks[block]) ?? Infinity)) / zoom);
    if (blocks.length === 0 || !(into(0) >= 0)) return { block: 0, into: 0 };

    let above = 0;
    let below = blocks.length;
    while (below - above > 1) {
        const middle = Math.floor((above + below) / 2);
        if (into(middle) >= 0) above = middle; else below = middle;
    }
    return { block: above, into: into(above) };
}

/**
 * The height in the window of a place in the text, on a page drawn at `zoom`; null for the beginning. A text that has
 * become shorter gives the beginning of its last block.
 */
export function heightOf(view: EditorView, { block = 0, into = 0 }: PlaceInText, zoom: number): number | null {
    if (block === 0 && into === 0) return null;
    const blocks = blocksOf(view);
    const there = block < blocks.length;
    const top = topOf(view, blocks[there ? block : blocks.length - 1] ?? 0);
    return top === null ? null : top + (there ? into * zoom : 0);
}
