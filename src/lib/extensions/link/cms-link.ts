import Link from '@tiptap/extension-link';
import { linkMayLead } from '@coolms/ui-client';

/** A host and its port, as in `example.com:8080`: no scheme, though the rule alone would take the host for one. */
const HOST_WITH_PORT = /^(?:localhost|[^\s/?#:@]+\.[^\s/?#:@]+):\d+(?:[/?#]|$)/i;

/**
 * A link of the text, which leads only where a link may lead (`linkMayLead`: the rule every client and the server share).
 * One that leads elsewhere is read as its words alone, whether it comes from a document, a paste, the source view or an
 * address that was typed, and `setLink` and `toggleLink` do not set it. `setMark` and content given as JSON ask nobody: such a
 * link is written out with no address.
 */
export const cmsLink = (): typeof Link => Link.configure({
    openOnClick: false,
    isAllowedUri: (url: string | undefined) => linkMayLead(url ?? ''),
    // An address typed, or pasted over selected words, becomes a link without the question above.
    shouldAutoLink: (url: string) => (linkMayLead(url) || HOST_WITH_PORT.test(url)) && Link.options.shouldAutoLink(url),
});
