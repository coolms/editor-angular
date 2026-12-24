import type { Node as PmNode } from '@tiptap/pm/model';
import { isRightToLeft } from './paragraph-direction';
import { countedOwn, shownFrom } from './shown-value';

/**
 * An indent, `left:N right:N firstLine:N|hanging:N`, in twips, any part left out. A left or right one below zero
 * reaches into the margin.
 */
export interface ParagraphIndent {
    readonly left?: number;
    readonly right?: number;
    readonly firstLine?: number;
    readonly hanging?: number;
}

const NUMBER = /^\d{1,5}$/;
const SIDE = /^-?\d{1,5}$/;

/** The indent a value states, or null where it is not one this reads (first line and hanging are never both). */
export function readIndent(value: string | null | undefined): ParagraphIndent | null {
    if (typeof value !== 'string' || value.trim() === '') return null;
    const out: { left?: number; right?: number; firstLine?: number; hanging?: number } = {};
    for (const part of value.trim().split(/\s+/)) {
        const [key, number, extra] = part.split(':');
        if (extra !== undefined || number === undefined) return null;
        if ((key === 'left' || key === 'right') && SIDE.test(number)) out[key] = Number(number);
        else if ((key === 'firstLine' || key === 'hanging') && NUMBER.test(number)) out[key] = Number(number);
        else return null;
    }
    return out.firstLine !== undefined && out.hanging !== undefined ? null : out;
}

/** The value of an indent, the parts it states in order; null for none. A left of 0 is stated: it overrides the style's. */
export function writeIndent(indent: ParagraphIndent): string | null {
    const parts = (['left', 'right', 'firstLine', 'hanging'] as const)
        .filter(key => indent[key] !== undefined)
        .map(key => `${key}:${indent[key]}`);
    return parts.length === 0 ? null : parts.join(' ');
}

/** The indent a paragraph shows after the file's styles and its list's level, as the server works it out; never saved. */
export const SHOWN_INDENT_ATTRIBUTE = 'data-shown-indent';

/** The attributes that hold a paragraph's shown indent while a document is open; for drawing alone, never written back. */
export const shownIndentAttributes = () => ({
    shownIndent: {
        default: null as string | null,
        parseHTML: (element: HTMLElement): string | null => element.getAttribute(SHOWN_INDENT_ATTRIBUTE),
        renderHTML: (): Record<string, string> => ({}),
    },
    shownIndentFrom: {
        default: null as string | null,
        parseHTML: (element: HTMLElement): string | null =>
            element.hasAttribute(SHOWN_INDENT_ATTRIBUTE) ? shownFrom(element, 'data-indent') : null,
        renderHTML: (): Record<string, string> => ({}),
    },
});

/** What one thing states together: a first line and a hanging one are two names of it. */
const PARTS = [['left'], ['right'], ['firstLine', 'hanging']] as const;

/**
 * The indent a paragraph or heading has on the page: what the file shows, with the paragraph's own over it, part by
 * part. A shown one that names no indent where the lines start has none there. As with the spacing, it holds only for what it was worked out from,
 * and a part the paragraph stated and states no more is no longer known.
 */
export function paragraphIndent(node: PmNode): ParagraphIndent | null {
    const own = readIndent(node.attrs['ownIndent'] as string | null | undefined);
    const given = readIndent(node.attrs['shownIndent'] as string | null | undefined);
    const counted = countedOwn(node, node.attrs['shownIndentFrom']);
    if (given === null || counted === null) return own;
    const shown: ParagraphIndent = isRightToLeft(node) ? { left: 0, right: 0, ...given } : { left: 0, ...given };
    if (!('ownIndent' in node.attrs) || counted === (node.attrs['ownIndent'] ?? '')) return shown;
    const before = readIndent(counted) ?? {};
    const now = own ?? {};
    const out: { -readonly [K in keyof ParagraphIndent]: ParagraphIndent[K] } = {};
    for (const names of PARTS) {
        const states = (indent: ParagraphIndent): boolean => names.some((name) => indent[name] !== undefined);
        const from = states(now) ? now : states(before) ? {} : shown;
        for (const name of names) if (from[name] !== undefined) out[name] = from[name];
    }
    return out;
}
