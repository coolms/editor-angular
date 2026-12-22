import type { Node as PmNode } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { ReplaceAroundStep } from '@tiptap/pm/transform';
import { isList } from './document-format';
import { readIndent, writeIndent } from './paragraph-indent';

/** How many lists a position stands in. */
function levelAt(doc: PmNode, pos: number): number {
    const $pos = doc.resolve(pos);
    let level = 0;
    for (let depth = $pos.depth; depth > 0; depth--) level += isList($pos.node(depth)) ? 1 : 0;
    return level;
}

/**
 * A paragraph moved to another list level, into a list or out of one takes the indent of where it now stands, as in
 * Word: the left indent it stated, and the hang that went with it, were of the level it left. Its right one stays.
 */
export function levelChangePlugin(): Plugin {
    return new Plugin({
        appendTransaction: (transactions, before, after) => {
            // Moving an item, wrapping and lifting are all steps around a kept piece; typing is not.
            if (!transactions.some((tr) => tr.steps.some((step) => step instanceof ReplaceAroundStep))) return null;
            const tr = after.tr;
            before.doc.descendants((node, pos) => {
                const indent = readIndent(node.attrs['ownIndent'] as string | null | undefined);
                if (indent === null) return !node.isTextblock;
                let at = pos;
                for (const { mapping } of transactions) {
                    const moved = mapping.mapResult(at, 1);
                    if (moved.deletedAfter) return false;
                    at = moved.pos;
                }
                const now = after.doc.nodeAt(at);
                if (now?.attrs['ownIndent'] !== node.attrs['ownIndent'] || levelAt(before.doc, pos) === levelAt(after.doc, at)) return false;
                tr.setNodeAttribute(at, 'ownIndent', writeIndent(indent.right === undefined ? {} : { right: indent.right }));
                return false;
            });
            return tr.docChanged ? tr : null;
        },
    });
}
