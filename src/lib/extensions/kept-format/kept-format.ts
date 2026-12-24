import { Extension, Mark } from '@tiptap/core';

/**
 * Formatting a Word file has and the editor has no field for: borders of a paragraph, small caps, turned text in a cell.
 * The server names it by an id of what the file says (`data-keep`), and a save sends the id back where it came from, so
 * the file keeps it. The id is all the editor carries; what it stands for never leaves the file.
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
 * On a paragraph, a heading, a table, its rows and its cells. Both halves of a split paragraph keep it, as in Word. A row
 * or a column more leaves a table the same table, and a copy has the look of the one it was made from.
 */
export const CmsKeptFormat = Extension.create({
    name: 'keptFormat',

    addGlobalAttributes() {
        return [{ types: ['paragraph', 'heading', 'table', 'tableRow', 'tableCell', 'tableHeader'], attributes: keepAttribute() }];
    },
});

/**
 * On a run of text: a span of its own, which other marks may stand around or inside. What is typed in such a run takes
 * it, as in Word.
 */
export const CmsKeptRunFormat = Mark.create({
    name: 'keptRunFormat',

    addAttributes: keepAttribute,

    parseHTML() {
        // Not consuming: the same span may carry the run's font and colour, which are read by a mark of their own.
        return [{
            tag: `span[${KEEP_ATTRIBUTE}]`, priority: 60, consuming: false,
            getAttrs: (element) => (keptId(element) === null ? false : {}),
        }];
    },

    renderHTML({ HTMLAttributes }) {
        return ['span', HTMLAttributes, 0];
    },
});
