import type { Node as PmNode } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { ReplaceAroundStep } from '@tiptap/pm/transform';
import { isList } from './document-format';
import { outerListsOf } from './outer-lists';
import { isRightToLeft } from './paragraph-direction';
import { readIndent, writeIndent } from './paragraph-indent';

/** How many lists a position stands in. */
function levelAt(doc: PmNode, pos: number): number {
    const $pos = doc.resolve(pos);
    let level = 0;
    for (let depth = $pos.depth; depth > 0; depth--) {
        const node = $pos.node(depth);
        level += isList(node) ? 1 + outerListsOf(node).length : 0;
    }
    return level;
}

/**
 * A paragraph moved to another list level, into a list or out of one takes the indent of where it now stands, as in
 * Word: the indent it stated where its lines start, the hang that went with it, and the indent the file showed it with
 * were of the level it left. Its own one where they end stays.
 * It stays in the file's list it was in at any level, and gives that up only out of every list. It is then said to be
 * taken out (`data-list-off`): where its style names the list, a save would put it back otherwise.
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
                const shown: unknown = node.attrs['shownIndent'];
                if (indent === null && !inFileList && typeof shown !== 'string') return false;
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
                    const end = isRightToLeft(node) ? 'left' : 'right';
                    tr.setNodeAttribute(at, 'ownIndent', writeIndent(indent[end] === undefined ? {} : { [end]: indent[end] }));
                }
                if (typeof shown === 'string' && now.attrs['shownIndent'] === shown) tr.setNodeAttribute(at, 'shownIndent', null);
                if (inFileList && level === 0 && now.isTextblock) {
                    for (const [key, value] of [['fileList', null], ['listOwn', false], ['listOff', true]] as const) tr.setNodeAttribute(at, key, value);
                }
                return false;
            });
            return tr.docChanged ? tr : null;
        },
    });
}
