import type { Node as PmNode } from '@tiptap/pm/model';
import { startSide } from './paragraph-direction';
import { paragraphIndent, readIndent, type ParagraphIndent } from './paragraph-indent';
import { isContextual, paragraphSpacing, type ParagraphSpacing } from './paragraph-spacing';

const PARAGRAPHS = new Set(['paragraph', 'heading']);
const LISTS = new Set(['bulletList', 'orderedList']);
export const LIST_ITEM = 'listItem';

export const isList = (node: PmNode): boolean => LISTS.has(node.type.name);

const styleOf = (node: PmNode): unknown => node.attrs['paragraphStyle'] ?? '';

/** The spacing of a paragraph between two others: one that asks for it drops its space beside its own style. */
function besides(above: PmNode | undefined, node: PmNode, below: PmNode | undefined): ParagraphSpacing | null {
    const spacing = paragraphSpacing(node);
    if (spacing === null || !isContextual(node)) return spacing;
    const alike = (other: PmNode | undefined): boolean => other !== undefined && styleOf(other) === styleOf(node);
    return { ...spacing, ...(alike(above) ? { before: 0 } : {}), ...(alike(below) ? { after: 0 } : {}) };
}

const read = new WeakMap<PmNode, ReadonlyMap<number, ParagraphSpacing | null>>();

/**
 * The spacing each paragraph and heading of a document has on the page, by its position. The drawing and the layout
 * both read it here, so they cannot differ. A list is no container to a file: its items are paragraphs that follow
 * each other, and the text around the list, like any others; a table cell or a quote starts anew.
 */
export function documentSpacings(doc: PmNode): ReadonlyMap<number, ParagraphSpacing | null> {
    const known = read.get(doc);
    if (known !== undefined) return known;
    const found = new Map<number, ParagraphSpacing | null>();
    const readContainer = (container: PmNode, start: number): void => {
        let run: { node: PmNode; pos: number }[] = [];
        const endRun = (): void => {
            run.forEach(({ node, pos }, at) => found.set(pos, besides(run[at - 1]?.node, node, run[at + 1]?.node)));
            run = [];
        };
        const walk = (parent: PmNode, from: number): void => parent.forEach((node, offset) => {
            const pos = from + offset;
            if (PARAGRAPHS.has(node.type.name)) {
                run.push({ node, pos });
            } else if (isList(node) || node.type.name === LIST_ITEM) {
                walk(node, pos + 1);
            } else {
                endRun();
                if (!node.isTextblock) readContainer(node, pos + 1);
            }
        });
        walk(container, start);
        endRun();
    };
    readContainer(doc, 0);
    read.set(doc, found);
    return found;
}

const readIndents = new WeakMap<PmNode, ReadonlyMap<number, ParagraphIndent | null>>();

/** The indent the file shows an item's paragraph at on the side its lines start, where the paragraph states none there itself. */
function levelIndent(item: PmNode, side: 'left' | 'right'): number | undefined {
    const paragraph = item.firstChild;
    if (paragraph === null || startSide(paragraph) !== side) return undefined;
    if (readIndent(paragraph.attrs['ownIndent'] as string | null | undefined)?.[side] !== undefined) return undefined;
    return paragraphIndent(paragraph)?.[side];
}

/**
 * The indent each paragraph and heading of a document has on the page, by its position; the drawing and the layout
 * both read it here. An item nothing says an indent for (a new one, or one moved here from another level) stands
 * where the item before it in its list does, else the one after it: the items of a list at one level stand together.
 */
export function documentIndents(doc: PmNode): ReadonlyMap<number, ParagraphIndent | null> {
    const known = readIndents.get(doc);
    if (known !== undefined) return known;
    const found = new Map<number, ParagraphIndent | null>();
    doc.descendants((node, pos) => {
        if (isList(node)) {
            for (const side of ['left', 'right'] as const) {
                const said = node.children.map((item) => levelIndent(item, side));
                let near = said.find((one) => one !== undefined);
                node.forEach((item, offset, index) => {
                    near = said[index] ?? near;
                    if (near === undefined || item.firstChild === null || startSide(item.firstChild) !== side) return;
                    const indent = paragraphIndent(item.firstChild);
                    // +1 into the list, +1 into the item.
                    if (indent?.[side] === undefined) found.set(pos + offset + 2, { ...indent, [side]: near });
                });
            }
        } else if (PARAGRAPHS.has(node.type.name) && !found.has(pos)) {
            found.set(pos, paragraphIndent(node));
        }
        return !node.isTextblock;
    });
    readIndents.set(doc, found);
    return found;
}

/** Whether the last paragraph of a list states the space after it, which then stands in place of the list's own. */
export function endStatesItsSpace(list: PmNode, pos: number, spacings: ReadonlyMap<number, ParagraphSpacing | null>): boolean {
    let node = list;
    let at = pos;
    while (!node.isTextblock && node.lastChild !== null) {
        at += node.nodeSize - 1 - node.lastChild.nodeSize;
        node = node.lastChild;
    }
    return spacings.get(at)?.after !== undefined;
}
