import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';

/**
 * The lock of a text that is held back. A page for reading only still has controls that answer: the language of a code
 * block, the kind of a callout, the line between two columns. None of them asks whether the page may be written, so the
 * change is refused where all of them end: nothing alters the document while `held` says so.
 */
export const createHeldText = (held: () => boolean): Extension => Extension.create({
    name: 'heldText',
    addProseMirrorPlugins() {
        return [new Plugin({ filterTransaction: (tr) => !tr.docChanged || !held() })];
    },
});
