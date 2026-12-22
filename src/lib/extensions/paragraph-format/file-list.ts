import { Fragment, Slice, type Node as PmNode } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';

/** The number, in its file, of the list an item belongs to: kept on the item's paragraph and saved as it came. */
export const LIST_ATTRIBUTE = 'data-list';

/** Present on an item that names its list itself, where another is in it through its style alone: saved as it came. */
export const LIST_OWN_ATTRIBUTE = 'data-list-own';

/** Present on a paragraph taken out of the list its style names: saved as it came. */
export const LIST_OFF_ATTRIBUTE = 'data-list-off';

/** A piece of a document with every list number in it changed; what holds none is the same node. */
function withLists(content: Fragment, change: (list: string) => string | null): Fragment {
    const nodes: PmNode[] = [];
    content.forEach((node) => {
        const inside = withLists(node.content, change);
        const list: unknown = node.attrs['fileList'];
        const next = typeof list === 'string' ? change(list) : list;
        nodes.push(next === list ? (inside === node.content ? node : node.copy(inside))
            : node.type.create({ ...node.attrs, fileList: next, ...(next === null ? { listOwn: false } : {}) }, inside, node.marks));
    });
    return nodes.some((node, at) => node !== content.child(at)) ? Fragment.fromArray(nodes) : content;
}

/**
 * A list number means something in its own file alone, so what is copied or dragged says which editor it left, and
 * what arrives from any other gives its numbers up: list 3 of one document is not list 3 of the next.
 */
export function ownListsPlugin(): Plugin {
    const from = `@${Math.random().toString(36).slice(2)}`;
    const mapped = (slice: Slice, change: (list: string) => string | null): Slice =>
        new Slice(withLists(slice.content, change), slice.openStart, slice.openEnd);
    return new Plugin({
        props: {
            transformCopied: (slice) => mapped(slice, (list) => list + from),
            transformPasted: (slice) => mapped(slice, (list) => list.endsWith(from) ? list.slice(0, -from.length) : null),
        },
    });
}
