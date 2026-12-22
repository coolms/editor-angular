import type { Node as PmNode } from '@tiptap/pm/model';
import { countedOwn, shownFrom } from './shown-value';

/** The way a paragraph is read, where the file says it on the paragraph itself: saved as it came. */
export const DIRECTION_ATTRIBUTE = 'dir';

/** The way it is read where its style alone says it: drawn, never saved. */
export const SHOWN_DIRECTION_ATTRIBUTE = 'data-shown-dir';

const directionIn = (name: string) => (element: HTMLElement): string | null => {
    const value = element.getAttribute(name)?.toLowerCase();
    return value === 'rtl' || value === 'ltr' ? value : null;
};

/** The attributes that hold a paragraph's direction, its own and the one it is shown with. */
export const directionAttributes = () => ({
    ownDirection: {
        default: null as string | null,
        parseHTML: directionIn(DIRECTION_ATTRIBUTE),
        renderHTML: (attrs: Record<string, unknown>): Record<string, string> =>
            typeof attrs['ownDirection'] === 'string' ? { [DIRECTION_ATTRIBUTE]: attrs['ownDirection'] } : {},
    },
    shownDirection: {
        default: null as string | null,
        parseHTML: directionIn(SHOWN_DIRECTION_ATTRIBUTE),
        renderHTML: (): Record<string, string> => ({}),
    },
    shownDirectionFrom: {
        default: null as string | null,
        parseHTML: (element: HTMLElement): string | null =>
            element.hasAttribute(SHOWN_DIRECTION_ATTRIBUTE) ? shownFrom(element, DIRECTION_ATTRIBUTE) : null,
        renderHTML: (): Record<string, string> => ({}),
    },
});

/** Whether a paragraph is read from right to left: as it says itself, else as its style does while it has that style. */
export function isRightToLeft(node: PmNode): boolean {
    const own: unknown = node.attrs['ownDirection'];
    if (typeof own === 'string') return own === 'rtl';
    return node.attrs['shownDirection'] === 'rtl' && countedOwn(node, node.attrs['shownDirectionFrom']) !== null;
}

/** The side a paragraph's lines start at, which is where its list marker stands; a list item is read as its paragraph. */
export const startSide = (node: PmNode): 'left' | 'right' => isRightToLeft(node) ? 'right' : 'left';
