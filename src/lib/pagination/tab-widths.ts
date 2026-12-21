import type { FlowItem, PlacedLine } from '@coolms/document-engine';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

/** One tab character in the document and the room the layout gave it, up to its stop. */
export interface TabWidth {
    readonly pos: number;
    readonly widthPx: number;
    readonly leader?: string;
}

export const tabWidthKey = new PluginKey<TabWidth[]>('coolmsTabWidths');

/**
 * Where each tab in the top-level paragraphs ends, as the LAYOUT placed it.
 *
 * The browser draws a tab as `tab-size` spaces, which is a column grid and knows nothing of a paragraph's stops; the
 * engine places it at its stop (left, centre, right or decimal) and keeps the tab as a piece of its own. A piece
 * carries its run and its text, and runs are the paragraph's spans one for one, so the tab's position in the
 * document is its span's start plus the characters of that run already placed.
 */
export function tabWidthsFrom(
    items: readonly FlowItem[],
    pages: readonly { readonly lines: readonly PlacedLine[] }[],
): TabWidth[] {
    const consumed = new Map<number, Map<number, number>>();
    const widths: TabWidth[] = [];

    for (const page of pages) {
        for (const placed of page.lines) {
            const item = items[placed.paragraphIndex] as { spans?: readonly { at: number }[] } | undefined;
            const spans = item?.spans;
            if (undefined === spans) continue;

            let offsets = consumed.get(placed.paragraphIndex);
            if (undefined === offsets) {
                offsets = new Map();
                consumed.set(placed.paragraphIndex, offsets);
            }

            for (const piece of placed.line.pieces) {
                const before = offsets.get(piece.runIndex) ?? 0;
                offsets.set(piece.runIndex, before + piece.text.length);
                const span = spans[piece.runIndex];
                if ('\t' !== piece.text || undefined === span) continue;

                const leader = (piece as { leader?: string }).leader;
                widths.push({
                    pos: span.at + before,
                    widthPx: piece.widthPx,
                    ...(undefined === leader ? {} : { leader }),
                });
            }
        }
    }

    return widths;
}

/**
 * Draws each tab at the width the layout gave it: the tab is kept as the character it is (the caret and a save see
 * a tab), and an inline box around it holds the room. `tab-size: 0` takes the browser's own advance away, so the
 * room is the layout's and nothing else. A leader is drawn by the class, not typed into the text.
 */
export function tabWidthPlugin(): Plugin<TabWidth[]> {
    return new Plugin<TabWidth[]>({
        key: tabWidthKey,
        state: {
            init: (): TabWidth[] => [],
            apply: (transaction, current): TabWidth[] => {
                const replacement = transaction.getMeta(tabWidthKey) as TabWidth[] | undefined;
                if (undefined !== replacement) return replacement;
                if (!transaction.docChanged) return current;

                // Kept, mapped, until the next layout: a tab that loses its room for a frame jumps the line.
                return current.map((tab) => ({ ...tab, pos: transaction.mapping.map(tab.pos) }));
            },
        },
        props: {
            decorations(state) {
                const tabs = tabWidthKey.getState(state) ?? [];
                if (0 === tabs.length) return DecorationSet.empty;

                const decorations: Decoration[] = [];
                for (const tab of tabs) {
                    // A position that no longer holds a tab -- typed over since the layout ran -- is skipped.
                    if (tab.pos < 0 || tab.pos + 1 > state.doc.content.size) continue;
                    if ('\t' !== state.doc.textBetween(tab.pos, tab.pos + 1)) continue;

                    decorations.push(Decoration.inline(tab.pos, tab.pos + 1, {
                        class: 'cms-tab' + (undefined === tab.leader ? '' : ' cms-tab--' + tab.leader),
                        style: 'width:' + Math.max(0, tab.widthPx) + 'px',
                    }));
                }

                return DecorationSet.create(state.doc, decorations);
            },
        },
    });
}
