import ListItem from '@tiptap/extension-list-item';
import { liftListItem } from '@tiptap/pm/schema-list';
import { INHERITED_ATTRIBUTE } from '../../inherited-run-values';
import { KEEP_ATTRIBUTE } from '../kept-format/kept-format';
import { LIST_ATTRIBUTE, LIST_OWN_ATTRIBUTE } from './file-list';
import { liftWithinOuterLists } from './outer-lists';
import { SHOWN_ALIGN_ATTRIBUTE } from './paragraph-align';
import { DIRECTION_ATTRIBUTE, SHOWN_DIRECTION_ATTRIBUTE } from './paragraph-direction';
import { SHOWN_INDENT_ATTRIBUTE } from './paragraph-indent';
import { MARK_ATTRIBUTE } from './paragraph-mark';
import { SHOWN_CONTEXTUAL_ATTRIBUTE, SHOWN_SPACING_ATTRIBUTE } from './paragraph-spacing';

/** What a paragraph of a file carries, which on a list item stands on the item itself. */
const CARRIED = [
    'data-style', 'data-spacing', 'data-indent', 'data-tabs', LIST_ATTRIBUTE, LIST_OWN_ATTRIBUTE, MARK_ATTRIBUTE,
    SHOWN_SPACING_ATTRIBUTE, SHOWN_CONTEXTUAL_ATTRIBUTE, SHOWN_INDENT_ATTRIBUTE, INHERITED_ATTRIBUTE, KEEP_ATTRIBUTE,
    DIRECTION_ATTRIBUTE, SHOWN_DIRECTION_ATTRIBUTE, SHOWN_ALIGN_ATTRIBUTE,
];

/** An element that starts a block of its own inside an item, where the item's own text ends. */
const BLOCK = /^(?:UL|OL|P|H[1-6]|TABLE|BLOCKQUOTE|PRE|DIV|FIGURE|HR)$/;

/**
 * A list item of a file is one paragraph, written `<li data-style="..">text</li>`. In the editor an item HOLDS a
 * paragraph, so what the item carries is handed to it: to the one it starts with, where that states none itself, or
 * to one made around its text. An item that carries nothing is read as it stands.
 */
export function itemWithItsParagraph(item: HTMLElement): HTMLElement {
    const carried = CARRIED.filter((name) => item.hasAttribute(name));
    const align = item.style.textAlign;
    if (carried.length === 0 && align === '') return item;

    const copy = item.cloneNode(true) as HTMLElement;
    const starts = [...copy.childNodes].find((node) => node.nodeType === Node.ELEMENT_NODE || (node.textContent ?? '').trim() !== '');
    let paragraph = starts instanceof HTMLElement && starts.tagName === 'P' ? starts : null;
    if (paragraph === null) {
        paragraph = document.createElement('p');
        while (copy.firstChild !== null && !BLOCK.test(copy.firstChild.nodeName)) paragraph.append(copy.firstChild);
        copy.prepend(paragraph);
    }
    for (const name of carried) {
        if (!paragraph.hasAttribute(name)) paragraph.setAttribute(name, item.getAttribute(name) ?? '');
    }
    if (align !== '' && paragraph.style.textAlign === '') paragraph.style.textAlign = align;
    return copy;
}

/**
 * The list item, read so that its paragraph keeps the format a file gives the item. One at a deeper level with none
 * above it moves out level by level, as any other does.
 */
export const CmsListItem = ListItem.extend({
    parseHTML() {
        return [{ tag: 'li', contentElement: (dom) => itemWithItsParagraph(dom) }];
    },

    addCommands() {
        return {
            ...this.parent?.(),
            liftListItem: () => ({ tr, state, dispatch }) =>
                liftWithinOuterLists(tr, dispatch !== undefined) || liftListItem(this.type)(state, dispatch),
        };
    },
});
