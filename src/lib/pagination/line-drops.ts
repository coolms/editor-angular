import type { FlowLineDrop } from '@coolms/document-engine';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export const lineDropKey = new PluginKey<readonly FlowLineDrop[]>('coolmsLineDrops');

/** Before the text it moves, after a page gap at the same place: a page opens first, then its line goes down. */
const DROP_SIDE = -1;

/** The room above a moved line: a block, so the line before it ends there and the text goes on below. */
export function lineDropElement(drop: FlowLineDrop): HTMLElement {
    const element = document.createElement('span');
    element.className = 'cms-line-drop';
    element.setAttribute('aria-hidden', 'true');
    element.style.height = `${drop.heightPx}px`;

    return element;
}

/**
 * Draws each line the layout moved below two floating tables where the layout put it. The browser runs text in any
 * strip a word fits in; Word files are laid out with a least room there, so the line is pushed down by the room the
 * layout says. A widget: never part of the document, never copied, nowhere the caret can land.
 */
export function lineDropPlugin(): Plugin<readonly FlowLineDrop[]> {
    return new Plugin<readonly FlowLineDrop[]>({
        key: lineDropKey,
        state: {
            init: (): readonly FlowLineDrop[] => [],
            apply: (transaction, current): readonly FlowLineDrop[] => {
                const replacement = transaction.getMeta(lineDropKey) as readonly FlowLineDrop[] | undefined;
                if (undefined !== replacement) return replacement;
                if (!transaction.docChanged) return current;

                // Kept, mapped, until the next layout: a line that loses its room for a frame jumps up and back.
                return current.map((drop) => ({ ...drop, at: transaction.mapping.map(drop.at, -1) }));
            },
        },
        props: {
            decorations(state) {
                const drops = (lineDropKey.getState(state) ?? [])
                    // Text can be gone since the layout ran; a drop belongs inside a paragraph or a heading.
                    .filter((drop) => drop.heightPx > 0 && drop.at >= 0 && drop.at <= state.doc.content.size
                        && state.doc.resolve(drop.at).parent.isTextblock);

                return DecorationSet.create(state.doc, drops.map((drop) => Decoration.widget(
                    drop.at, () => lineDropElement(drop), { side: DROP_SIDE, ignoreSelection: true, key: `drop-${drop.heightPx}` })));
            },
        },
    });
}
