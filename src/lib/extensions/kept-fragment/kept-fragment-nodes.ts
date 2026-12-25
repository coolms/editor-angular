import { Extension, Node, mergeAttributes } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { Node as PmNode } from '@tiptap/pm/model';

/**
 * What the editor does not understand in a .docx, kept as it came: a locked chip naming what it is. The server holds the fragment itself; the editor holds only its id,
 * kind and label, and gives the id back where the chip stands when the document is saved.
 *
 * In the HTML the server writes and reads:
 *   block:  <div data-kept-fragment="ID" data-kind="KIND" data-label="LABEL" data-removable></div>
 *   inline: <span data-kept-fragment="ID" data-kind="KIND" data-label="LABEL" data-removable></span>
 * `data-removable` is present when the person may remove it.
 *
 * Locked: no edit loses, copies or invents one. A kept fragment leaves the document only through
 * `removeKeptFragment`, which the host calls after asking the person; an id the document did not open with is never
 * let in (the server refuses an unknown id, and one used twice).
 */
export const KEPT_ATTRIBUTE = 'data-kept-fragment';
export const KEPT_BLOCK = 'keptFragment';
export const KEPT_INLINE = 'keptFragmentInline';

/** The kind of the kept mark of an endnote: drawn as the raised number it is, not as a chip. */
export const KEPT_ENDNOTE = 'endnote';

/** The event the chip's Remove raises, for the host to ask the person and then call `removeKeptFragment`. */
export const KEPT_REMOVE_EVENT = 'cms-kept-remove';

export interface KeptRemoveRequest {
    readonly id: string;
    readonly label: string;
}

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        keptFragment: {
            /** Removes the kept fragment with this id: the one way it leaves the document. */
            removeKeptFragment: (id: string) => ReturnType;
        };
    }
}

const REMOVING = 'cmsKeptRemoving';

function keptAttributes() {
    return {
        id: {
            default: '',
            parseHTML: (el: HTMLElement) => el.getAttribute(KEPT_ATTRIBUTE) ?? '',
            renderHTML: (a: { id: string }) => ({ [KEPT_ATTRIBUTE]: a.id }),
        },
        kind: {
            default: '',
            parseHTML: (el: HTMLElement) => el.getAttribute('data-kind') ?? '',
            renderHTML: (a: { kind: string }) => ({ 'data-kind': a.kind }),
        },
        label: {
            default: '',
            parseHTML: (el: HTMLElement) => el.getAttribute('data-label') ?? '',
            renderHTML: (a: { label: string }) => ({ 'data-label': a.label }),
        },
        removable: {
            default: false,
            parseHTML: (el: HTMLElement) => el.hasAttribute('data-removable'),
            renderHTML: (a: { removable: boolean }) => (a.removable ? { 'data-removable': '' } : {}),
        },
    };
}

/** The chip: what it is, and Remove where the person may (an endnote's while its number is selected). Not editable inside. */
function chipView(inline: boolean) {
    return ({ node, editor }: { node: PmNode; editor: { isEditable: boolean } }) => {
        const note = inline && KEPT_ENDNOTE === node.attrs['kind'];
        const dom = document.createElement(inline ? 'span' : 'div');
        dom.className = note ? 'cms-kept-note' : inline ? 'cms-kept cms-kept--inline' : 'cms-kept';
        dom.setAttribute('contenteditable', 'false');
        dom.setAttribute('data-kept-fragment', String(node.attrs['id']));
        const label = String(node.attrs['label'] || node.attrs['kind'] || 'Kept content');
        dom.setAttribute('title', `${label}: kept as it is, not editable here`);

        if (!note) {
            const icon = document.createElement('i');
            icon.className = 'bi bi-lock';
            icon.setAttribute('aria-hidden', 'true');
            dom.appendChild(icon);
            const text = document.createElement('span');
            text.className = 'cms-kept__label';
            text.textContent = label;
            dom.appendChild(text);
        }

        if (node.attrs['removable'] === true && editor.isEditable) {
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'cms-kept__remove';
            remove.setAttribute('aria-label', `Remove ${label}`);
            remove.textContent = '×';
            remove.addEventListener('mousedown', e => e.preventDefault());
            remove.addEventListener('click', () => {
                dom.dispatchEvent(new CustomEvent<KeptRemoveRequest>(KEPT_REMOVE_EVENT, {
                    bubbles: true,
                    detail: { id: String(node.attrs['id']), label },
                }));
            });
            dom.appendChild(remove);
        }
        return { dom };
    };
}

export const KeptFragmentNode = Node.create({
    name: KEPT_BLOCK,
    group: 'block',
    atom: true,
    selectable: true,
    draggable: true,
    addAttributes: keptAttributes,
    parseHTML() {
        return [{ tag: `div[${KEPT_ATTRIBUTE}]`, priority: 100 }];
    },
    renderHTML({ HTMLAttributes }) {
        return ['div', mergeAttributes(HTMLAttributes)];
    },
    addNodeView() {
        return chipView(false);
    },
});

export const KeptFragmentInlineNode = Node.create({
    name: KEPT_INLINE,
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,
    addAttributes: keptAttributes,
    parseHTML() {
        return [{ tag: `span[${KEPT_ATTRIBUTE}]`, priority: 100 }];
    },
    renderHTML({ HTMLAttributes }) {
        return ['span', mergeAttributes(HTMLAttributes)];
    },
    addNodeView() {
        return chipView(true);
    },
});

/** Every kept fragment id in a document, in order, repeats included. */
export function keptIdsOf(doc: PmNode): string[] {
    const ids: string[] = [];
    doc.descendants(n => {
        if (n.type.name === KEPT_BLOCK || n.type.name === KEPT_INLINE) ids.push(String(n.attrs['id']));
        return true;
    });
    return ids;
}

const keptKey = new PluginKey<ReadonlySet<string>>('cmsKeptFragments');

/**
 * The lock: a change may move kept fragments, never lose one (but by `removeKeptFragment`), copy one, or bring in an
 * id the document did not open with. The ids it opened with are those the editor was made with: the editor loads a
 * document by being made with it, so no change, not even one replacing the whole document, can set them anew.
 */
export const KeptFragmentGuard = Extension.create({
    name: 'keptFragmentGuard',
    addCommands() {
        return {
            removeKeptFragment: (id: string) => ({ tr, state, dispatch }) => {
                let at = -1;
                let size = 0;
                state.doc.descendants((n, pos) => {
                    if (at < 0 && (n.type.name === KEPT_BLOCK || n.type.name === KEPT_INLINE) && n.attrs['id'] === id) {
                        at = pos;
                        size = n.nodeSize;
                    }
                    return at < 0;
                });
                if (at < 0) return false;
                if (dispatch) {
                    tr.delete(at, at + size).setMeta(REMOVING, id);
                }
                return true;
            },
        };
    },
    addProseMirrorPlugins() {
        return [new Plugin<ReadonlySet<string>>({
            key: keptKey,
            state: {
                init: (_config, state) => new Set(keptIdsOf(state.doc)),
                apply: (_tr, known) => known,
            },
            filterTransaction: (tr, state) => {
                if (!tr.docChanged) return true;
                const known = keptKey.getState(state) ?? new Set<string>();
                const before = keptIdsOf(state.doc);
                const after = keptIdsOf(tr.doc);
                if (new Set(after).size !== after.length) return false;
                if (after.some(id => !known.has(id))) return false;
                const removing = tr.getMeta(REMOVING) as string | undefined;
                return before.every(id => after.includes(id) || id === removing);
            },
        })];
    },
});
