import { Extension } from '@tiptap/core';

/**
 * Formatting a Word file has and the editor has no field for: a table's style, its caption and its place on the page,
 * turned text and margins of a cell. The server names it by an id of what the file says (`data-keep`), and a save sends
 * the id back where it came from, so the file keeps it. The id is all the editor carries; what it stands for never leaves the file.
 */
export const KEEP_ATTRIBUTE = 'data-keep';

/** An id as the server writes it; anything else is not one, and is dropped. */
const KEPT = /^[0-9a-f]{12}$/;

const keptId = (element: HTMLElement): string | null => {
    const id = element.getAttribute(KEEP_ATTRIBUTE);
    return id !== null && KEPT.test(id) ? id : null;
};

const keepAttribute = () => ({
    keep: {
        default: null as string | null,
        parseHTML: keptId,
        renderHTML: (attrs: Record<string, unknown>): Record<string, string> =>
            typeof attrs['keep'] === 'string' ? { [KEEP_ATTRIBUTE]: attrs['keep'] } : {},
    },
});

/**
 * On a table, its rows and its cells. A row or a column more leaves a table the same table, and a copy has the look of
 * the one it was made from.
 */
export const CmsKeptFormat = Extension.create({
    name: 'keptFormat',

    addGlobalAttributes() {
        return [{ types: ['table', 'tableRow', 'tableCell', 'tableHeader'], attributes: keepAttribute() }];
    },
});
