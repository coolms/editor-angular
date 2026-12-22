import BulletList from '@tiptap/extension-bullet-list';
import OrderedList from '@tiptap/extension-ordered-list';
import type { DOMOutputSpec, Node as PmNode, NodeRange, NodeType, TagParseRule } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';

/** Hands a list the lists around it while HTML is read; never saved: what is saved is those lists themselves. */
const HANDED = 'data-outer-lists';

/** The lists around one, from the outside in. A Word list has nine levels, so eight around the last. */
const OUTER = /^(?:ul|ol)(?: (?:ul|ol)){0,7}$/;
const MOST_OUTER = 8;

const LIST_TAG = /^(?:UL|OL)$/;

function handedTo(list: Element): string | null {
    const outer = list.getAttribute(HANDED) ?? '';
    return OUTER.test(outer) ? outer : null;
}

/** The lists a list stands in that have no item of their own above it: `ul` for the inner list of `<ul><ul><li>`. */
export function outerListsOf(list: PmNode): readonly string[] {
    const outer: unknown = list.attrs['outerLists'];
    return typeof outer === 'string' ? outer.split(' ') : [];
}

/**
 * Takes apart a list that starts with a list, which is how a file's item at a deeper level with none above it is
 * written: `<ul><ul><li>deep</li></ul><li>flat</li></ul>`. A list of the editor holds items alone, so each inner list
 * is told the lists it stood in, and the items after them get a list of their own beside it. The levels stay as they
 * were; read as it stands, the outer list would be given an empty item nobody wrote. False for any other list.
 *
 * The parser has by then moved a list that follows an item into that item, so the inner lists come first.
 */
function takenApart(list: HTMLElement): boolean {
    const first = list.firstElementChild;
    if (first === null || !LIST_TAG.test(first.tagName)) return false;
    const around = [...(handedTo(list)?.split(' ') ?? []), list.tagName.toLowerCase()].slice(-MOST_OUTER).join(' ');
    let own: HTMLElement | null = null;
    for (const child of [...list.children]) {
        if (own === null && LIST_TAG.test(child.tagName)) {
            if (!child.hasAttribute(HANDED)) child.setAttribute(HANDED, around);
            continue;
        }
        if (own === null) {
            own = list.cloneNode(false) as HTMLElement;
            own.setAttribute(HANDED, handedTo(list) ?? '');
            list.insertBefore(own, child);
        }
        own.append(child);
    }
    return true;
}

const outerListsAttribute = () => ({ outerLists: { default: null as string | null, parseHTML: handedTo, renderHTML: () => ({}) } });

/** The list's own rules, and before them one that reads what is in a list to be taken apart and not that list. */
function rulesFor(rules: readonly TagParseRule[]): TagParseRule[] {
    return [
        ...rules.map((rule): TagParseRule => ({ ...rule, priority: 60, skip: true, getAttrs: (list) => takenApart(list) ? null : false })),
        ...rules,
    ];
}

const inOuterLists = (list: PmNode, spec: DOMOutputSpec): DOMOutputSpec =>
    outerListsOf(list).reduceRight<DOMOutputSpec>((inner, tag) => [tag, inner], spec);

/** The selected items of the innermost list the selection stands in; its parent is that list. */
function selectedItems(tr: Transaction): NodeRange | null {
    const { $from, $to } = tr.selection;
    return $from.blockRange($to, (node) => node.firstChild?.type.name === 'listItem');
}

/**
 * Changes the kind of the list the selection stands in, where it or a list beside it stands in outer lists. The stock
 * command forgets those, and joins a neighbour that is now of the same kind, whose items may be at another level.
 * False for any other list, and for one of that kind already.
 */
function changesKind(tr: Transaction, kind: NodeType, dispatch: boolean): boolean {
    const range = selectedItems(tr);
    if (range === null || range.parent.type === kind) return false;
    const at = range.$from.before(range.depth);
    const beside = [range.parent, tr.doc.resolve(at).nodeBefore, tr.doc.nodeAt(at + range.parent.nodeSize)];
    if (!beside.some((list) => list !== null && outerListsOf(list).length > 0)) return false;
    if (dispatch) tr.setNodeMarkup(at, kind, { outerLists: range.parent.attrs['outerLists'] as unknown });
    return true;
}

/** The bullet list, which keeps the level of items that have none above them. */
export const CmsBulletList = BulletList.extend({
    addAttributes() { return { ...this.parent?.(), ...outerListsAttribute() }; },
    parseHTML() { return rulesFor([{ tag: 'ul' }]); },
    renderHTML(props) { return inOuterLists(props.node, this.parent?.(props) ?? ['ul', 0]); },
    addCommands() {
        const stock = this.parent?.();
        return {
            ...stock,
            toggleBulletList: () => (props) =>
                changesKind(props.tr, this.type, props.dispatch !== undefined) || (stock?.toggleBulletList?.()(props) ?? false),
        };
    },
});

/** The numbered list, which keeps the level of items that have none above them. */
export const CmsOrderedList = OrderedList.extend({
    addAttributes() { return { ...this.parent?.(), ...outerListsAttribute() }; },
    parseHTML() { return rulesFor([{ tag: 'ol' }]); },
    renderHTML(props) { return inOuterLists(props.node, this.parent?.(props) ?? ['ol', 0]); },
    addCommands() {
        const stock = this.parent?.();
        return {
            ...stock,
            toggleOrderedList: () => (props) =>
                changesKind(props.tr, this.type, props.dispatch !== undefined) || (stock?.toggleOrderedList?.()(props) ?? false),
        };
    },
});

/**
 * Moves the selected items of a list that stands in outer lists one level out: they get a list of the same kind with
 * one outer list fewer, and the items before and after keep theirs. False for items of any other list, whose level is
 * their nesting.
 */
export function liftWithinOuterLists(tr: Transaction, dispatch: boolean): boolean {
    const range = selectedItems(tr);
    if (range === null) return false;
    const list = range.parent;
    const outer = outerListsOf(list);
    if (outer.length === 0) return false;
    if (!dispatch) return true;
    if (range.endIndex < list.childCount) tr.split(range.end);
    if (range.startIndex > 0) tr.split(range.start);
    const at = range.startIndex > 0 ? range.start + 1 : range.start - 1;
    tr.setNodeMarkup(at, undefined, { ...list.attrs, outerLists: outer.slice(0, -1).join(' ') || null }).scrollIntoView();
    return true;
}
