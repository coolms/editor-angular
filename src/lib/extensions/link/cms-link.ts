import { Mark, type Extension, type Node } from '@tiptap/core';
import Link from '@tiptap/extension-link';
import { linkMayLead } from '@coolms/ui-client';

/** A host and its port, as in `example.com:8080`: no scheme, though the rule alone would take the host for one. */
const HOST_WITH_PORT = /^(?:localhost|[^\s/?#:@]+\.[^\s/?#:@]+):\d+(?:[/?#]|$)/i;

/**
 * A link of the text, which leads only where a link may lead (`linkMayLead`: the rule every client and the server share).
 * One that leads elsewhere is read as its words alone, whether it comes from a document, a paste, the source view or an
 * address that was typed, and `setLink` and `toggleLink` do not set it. `setMark` and content given as JSON ask nobody: such a
 * link is written out with no address. What is typed at its end is no part of it.
 */
export const cmsLink = (): typeof Link => Link.extend({ inclusive: false }).configure({
    openOnClick: false,
    isAllowedUri: (url: string | undefined) => linkMayLead(url ?? ''),
    // An address typed, or pasted over selected words, becomes a link without the question above.
    shouldAutoLink: (url: string) => (linkMayLead(url) || HOST_WITH_PORT.test(url)) && Link.options.shouldAutoLink(url),
});

/** What the editor says of a link by itself: the window it opens in, and what it is to the page. */
const GIVEN = ['target', 'rel'] as const;

/**
 * The link of a text that is written over its file. What it says is what was read: a link that names no window and no
 * relation is given none, since a visitor would see every link of a page he knows open a new window. Only a link made here
 * gets what the editor gives every link. Any other unit comes back as it is.
 */
export function linkAsRead<T extends Extension | Node | Mark>(unit: T): T | Mark {
    if (unit.name !== 'link' || !(unit instanceof Mark)) return unit;

    return unit.extend({
        addAttributes() {
            const all: Record<string, object> = this.parent?.() ?? {};

            // Nothing said is read as such, for an attribute that is not there takes what the editor gives.
            return { ...all, ...Object.fromEntries(GIVEN.map((name) => [name, { ...all[name], parseHTML: (element: HTMLElement) => element.getAttribute(name) ?? '' }])) };
        },
        renderHTML(props) {
            const [tag, says, inside] = this.parent!(props) as unknown as [string, Record<string, unknown>, 0];

            return [tag, { ...says, ...Object.fromEntries(GIVEN.map((name) => [name, says[name] === '' ? null : says[name]])) }, inside];
        },
    });
}
