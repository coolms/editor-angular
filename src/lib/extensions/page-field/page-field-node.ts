import { Node } from '@tiptap/core';

/** On a span that shows a page number or a number of pages: which of them. The server writes it and reads it back. */
export const PAGE_FIELD_ATTRIBUTE = 'data-page-field';

/** How it is written (`\* roman`), as the file says it. Carried only: the server checks it when it comes back. */
export const PAGE_SWITCHES_ATTRIBUTE = 'data-page-switches';

export const PAGE_FIELD_NODE_NAME = 'pageField';

/** The number of the page, of the document's pages and of the section's pages. Any other field is only its text here. */
const KINDS: ReadonlySet<string> = new Set(['PAGE', 'NUMPAGES', 'SECTIONPAGES']);

const kindOf = (element: HTMLElement): string => (element.getAttribute(PAGE_FIELD_ATTRIBUTE) ?? '').trim().toUpperCase();

/**
 * A page number in the text of a Word file: `<span data-page-field="PAGE">7</span>`.
 *
 * One piece, not text: Word works the number out on each page, so a digit typed into it would be gone at the next
 * opening. Without the node the span is stripped, the digit stays, and every page shows the same number after a save.
 * Bold, size, colour and font stand around it, as marks do for any inline piece. It shows what the file last showed.
 */
export const PageFieldNode = Node.create({
    name: PAGE_FIELD_NODE_NAME,
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,
    draggable: false,

    addAttributes() {
        return {
            kind: { default: 'PAGE', parseHTML: kindOf, rendered: false },
            switches: {
                default: null as string | null,
                parseHTML: (element: HTMLElement): string | null => element.getAttribute(PAGE_SWITCHES_ATTRIBUTE),
                rendered: false,
            },
            /** Empty where the file has no number for it yet. */
            shown: { default: '', parseHTML: (element: HTMLElement): string => element.textContent ?? '', rendered: false },
        };
    },

    parseHTML() {
        return [{
            tag: `span[${PAGE_FIELD_ATTRIBUTE}]`,
            // Before the rules that read a span as the format of a text.
            priority: 100,
            getAttrs: (element: HTMLElement): false | null => KINDS.has(kindOf(element)) ? null : false,
        }];
    },

    renderHTML({ node }) {
        const { kind, switches, shown } = node.attrs as { kind: string; switches: string | null; shown: string };

        // An attribute that is null is not written.
        return ['span', { [PAGE_FIELD_ATTRIBUTE]: kind, [PAGE_SWITCHES_ATTRIBUTE]: switches }, shown];
    },

    renderText({ node }) {
        return String(node.attrs['shown']);
    },
});
