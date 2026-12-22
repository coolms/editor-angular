import type { Node as PmNode } from '@tiptap/pm/model';

/*
 * What a file's styles and lists make a paragraph look like is worked out by the server and shown, never saved. It
 * holds only for what it was worked out from: the element, its style, and what the paragraph states itself.
 */

/** What an element's shown value was worked out from, `own` being the attribute the paragraph states its own in. */
export const shownFrom = (element: HTMLElement, own: string): string =>
    JSON.stringify([element.tagName, element.getAttribute('data-style') ?? '', element.getAttribute(own) ?? '']);

/** The own value a shown one was worked out with; null where the node is no longer what it was worked out from. */
export function countedOwn(node: PmNode, from: unknown): string | null {
    if (typeof from !== 'string') return null;
    const [tag, style, counted] = JSON.parse(from) as [string, string, string];
    if (tag !== (node.type.name === 'heading' ? `H${String(node.attrs['level'])}` : 'P')) return null;
    // An editor that does not keep a paragraph's style or own values cannot change them either.
    return 'paragraphStyle' in node.attrs && style !== (node.attrs['paragraphStyle'] ?? '') ? null : counted;
}
