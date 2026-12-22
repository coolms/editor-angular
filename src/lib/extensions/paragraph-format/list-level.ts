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
 * It stays in the file's list it was in at any level, and gives that up only out of every list.
 */
export function levelChangePlugin(): Plugin {
    return new Plugin({
        appendTransaction: (transactions, before, after) => {
            // Moving an item, wrapping and lifting are all steps around a kept piece; typing is not.
            if (!transactions.some((tr) => tr.steps.some((step) => step instanceof ReplaceAroundStep))) return null;
            const tr = after.tr;
            before.doc.descendants((node, pos) => {
                if (!node.isTextblock) return true;
                const indent = readIndent(node.attrs['ownIndent'] as string | null | undefined);
                const inFileList = typeof node.attrs['fileList'] === 'string';
                if (indent === null && !inFileList) return false;
                let at = pos;
                for (const { mapping } of transactions) {
                    const moved = mapping.mapResult(at, 1);
                    if (moved.deletedAfter) return false;
                    at = moved.pos;
                }
                const now = after.doc.nodeAt(at);
                const level = levelAt(after.doc, at);
                if (now === null || levelAt(before.doc, pos) === level) return false;
                if (indent !== null && now.attrs['ownIndent'] === node.attrs['ownIndent']) {
                    tr.setNodeAttribute(at, 'ownIndent', writeIndent(indent.right === undefined ? {} : { right: indent.right }));
                }
                if (inFileList && level === 0 && now.isTextblock) tr.setNodeAttribute(at, 'fileList', null);
                return false;
            });
            return tr.docChanged ? tr : null;
        },
    });
}
