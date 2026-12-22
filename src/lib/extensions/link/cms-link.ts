import Link from '@tiptap/extension-link';
import { linkMayLead } from '@coolms/ui-client';

/**
 * A link of the text, which leads only where a link may lead (`linkMayLead`: the rule every client and the server share).
 * One that leads elsewhere is read as its words alone, whether it comes from a document, a paste, the source view or an
 * address that was typed, and no command sets it.
 */
export const cmsLink = (): typeof Link => Link.configure({
    openOnClick: false,
    isAllowedUri: (url: string | undefined) => linkMayLead(url ?? ''),
});
