import type { Node as PmNode } from '@tiptap/pm/model';
import { countedOwn, shownFrom } from './shown-value';

/** Where a paragraph's style puts its lines, on one that does not say it itself; read, never saved. */
export const SHOWN_ALIGN_ATTRIBUTE = 'data-shown-align';

export type ShownAlign = 'left' | 'center' | 'right' | 'justify';

export const isShownAlign = (value: unknown): value is ShownAlign =>
    value === 'left' || value === 'center' || value === 'right' || value === 'justify';

/** The attributes that hold where a style puts a paragraph's lines while a document is open; for drawing alone, never written back. */
export const shownAlignAttributes = () => ({
    shownAlign: {
        default: null as ShownAlign | null,
        parseHTML: (element: HTMLElement): ShownAlign | null => {
            const said = element.getAttribute(SHOWN_ALIGN_ATTRIBUTE);
            return isShownAlign(said) ? said : null;
        },
        renderHTML: (): Record<string, string> => ({}),
    },
    shownAlignFrom: {
        default: null as string | null,
        parseHTML: (element: HTMLElement): string | null =>
            element.hasAttribute(SHOWN_ALIGN_ATTRIBUTE) ? shownFrom(element, '') : null,
        renderHTML: (): Record<string, string> => ({}),
    },
});

/** Where its style puts the lines of a paragraph or heading, as far as the file still says; null where no style does. */
export function alignOfStyle(node: PmNode): ShownAlign | null {
    const shown: unknown = node.attrs['shownAlign'];
    return isShownAlign(shown) && countedOwn(node, node.attrs['shownAlignFrom']) !== null ? shown : null;
}
