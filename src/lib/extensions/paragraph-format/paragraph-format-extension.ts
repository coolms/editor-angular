import { Extension } from '@tiptap/core';
import type { Node as PmNode } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { documentIndents, documentSpacings, endStatesItsSpace, isList, LIST_ITEM } from './document-format';
import { LIST_ATTRIBUTE, LIST_OFF_ATTRIBUTE, LIST_OWN_ATTRIBUTE, ownListsPlugin } from './file-list';
import { levelChangePlugin } from './list-level';
import { outerListsOf } from './outer-lists';
import { alignOfStyle } from './paragraph-align';
import { directionAttributes, isRightToLeft, startSide } from './paragraph-direction';
import { paragraphIndent, readIndent, writeIndent, type ParagraphIndent } from './paragraph-indent';
import { emptyParagraphLook, MARK_ATTRIBUTE, markStyles, typeAsMarkPlugin } from './paragraph-mark';
import { readSpacing, spacingLook, writeSpacing, type ParagraphSpacing } from './paragraph-spacing';
import { attributesOfStyle, runInParagraph, type DocumentParagraphStyle } from './style-look';

/** The node types a paragraph's own format may sit on. */
const FORMATTED = ['paragraph', 'heading'];

/** Word's step for Increase and Decrease indent: half an inch, in twips. */
export const INDENT_STEP_TWIPS = 720;

/** The styles that draw a paragraph's indent on the page; drawn, never saved. */
function indentStyles(indent: ParagraphIndent | null): string[] {
    const drawn: string[] = [];
    if (indent?.left !== undefined) drawn.push(`margin-left: ${indent.left / 20}pt`);
    if (indent?.right !== undefined) drawn.push(`margin-right: ${indent.right / 20}pt`);
    if (indent?.firstLine !== undefined) drawn.push(`text-indent: ${indent.firstLine / 20}pt`);
    if (indent?.hanging !== undefined) drawn.push(`text-indent: -${indent.hanging / 20}pt`);
    return drawn;
}

/** How far in an edge of a list or an item stands: a stated distance from the page's own margin, and list steps past it. */
interface Edge {
    readonly pt: number;
    readonly steps: number;
}

const AT_MARGIN: Edge = { pt: 0, steps: 0 };

/** Where what stands in a list or an item starts from, and which way it is read unless it says so itself. */
interface Place {
    readonly left: Edge;
    readonly right: Edge;
    readonly rightToLeft: boolean;
}

/** The margin that brings an item's edge from where the lists around it leave it to where it stands. */
const between = (to: Edge, from: Edge): string =>
    `calc(${to.pt - from.pt}pt + ${to.steps - from.steps} * var(--cms-list-step, 1.5em))`;

/**
 * The format of a document as decorations: drawn, never saved. An item's indent moves the item, so its marker goes
 * with it, and its first line starts at its text, whose marker the browser hangs beside it: on the left, or on the
 * right of an item read from there.
 */
function drawnFormat(doc: PmNode): Decoration[] {
    const spacings = documentSpacings(doc);
    const indents = documentIndents(doc);
    const places = new Map<PmNode, Place>();
    const drawn: Decoration[] = [];
    const draw = (node: PmNode, pos: number, look: Record<string, string> | null): void => {
        if (look !== null) drawn.push(Decoration.node(pos, pos + node.nodeSize, look));
    };
    doc.descendants((node, pos, parent) => {
        const outer = (parent === null ? undefined : places.get(parent)) ?? { left: AT_MARGIN, right: AT_MARGIN, rightToLeft: false };
        if (isList(node)) {
            // Each list is a step in from the left, by its own padding.
            places.set(node, { ...outer, left: { pt: outer.left.pt, steps: outer.left.steps + outerListsOf(node).length + 1 } });
            draw(node, pos, endStatesItsSpace(node, pos, spacings) ? { style: 'margin-bottom: 0' } : null);
        } else if (node.type.name === LIST_ITEM) {
            // The indent of its paragraph, where it is known, stands in place of the list's step.
            const { left, right } = indents.get(pos + 1) ?? {};
            const stated = (twips: number | undefined): Edge | null => twips === undefined ? null : { pt: twips / 20, steps: 0 };
            if (node.firstChild !== null && isRightToLeft(node.firstChild)) {
                const steps = outerListsOf(parent as PmNode).length + 1;
                const own: Place = {
                    left: stated(left) ?? AT_MARGIN,
                    right: stated(right) ?? { ...outer.right, steps: outer.right.steps + steps },
                    rightToLeft: true,
                };
                places.set(node, own);
                draw(node, pos, { dir: 'rtl', style: `margin-left: ${between(own.left, outer.left)}; margin-right: ${between(own.right, outer.right)}` });
            } else {
                const own = stated(left);
                places.set(node, { left: own ?? outer.left, right: outer.right, rightToLeft: false });
                draw(node, pos, own === null ? null : { style: `margin-left: ${between(own, outer.left)}` });
                draw(node, pos, outer.rightToLeft ? { dir: 'ltr' } : null);
            }
        }
        if (!FORMATTED.includes(node.type.name)) return true;
        const indent = indents.get(pos) ?? null;
        const rightToLeft = isRightToLeft(node);
        const shown = parent?.type.name !== LIST_ITEM ? indent : indent?.right === undefined || rightToLeft ? null : { right: indent.right };
        // Its own alignment is in the node itself, and stands over its style's.
        const align = (node.attrs['align'] ?? null) === null ? alignOfStyle(node) : null;
        const look = paragraphFormatLook(spacings.get(pos) ?? null, shown,
            [...markStyles(emptyParagraphLook(node)), ...(align === null ? [] : [`text-align: ${align}`])]);
        // An element takes the direction of what it stands in, so one read the other way says so.
        draw(node, pos, rightToLeft === outer.rightToLeft ? look : { ...look, dir: rightToLeft ? 'rtl' : 'ltr' });
        return false;
    });
    return drawn;
}

/** What a paragraph's spacing and indent look like on the page: attributes that are drawn, never saved. */
export function paragraphFormatLook(
    spacing: ParagraphSpacing | null, indent: ParagraphIndent | null, others: readonly string[] = [],
): Record<string, string> | null {
    return spacingLook(spacing, [...indentStyles(indent), ...others]);
}

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        cmsParagraphFormat: {
            /** Give the paragraphs in the selection one of the file's paragraph styles, or none. */
            setParagraphStyle: (styleId: string | null) => ReturnType;
            /** Set the line spacing of the paragraphs in the selection (240ths of a line: 240 single, 360 one and a half). */
            setLineSpacing: (line: number | null) => ReturnType;
            /** Move the paragraphs in the selection in or out by one step; never below the margin, never a list item. */
            indentParagraph: (by: 1 | -1) => ReturnType;
        };
    }
}

export interface ParagraphFormatOptions {
    /** The file's paragraph styles by id (`stylesById`), asked for when one is chosen. */
    readonly styles: () => ReadonlyMap<string, DocumentParagraphStyle>;
}

/** Whether what stands at a position is inside a table. */
function isInTable(doc: PmNode, pos: number): boolean {
    const at = doc.resolve(pos);
    for (let depth = at.depth; depth > 0; depth--) {
        if (at.node(depth).type.spec['tableRole'] !== undefined) return true;
    }
    return false;
}

/**
 * A paragraph's own format from a Word file: its paragraph style (`data-style`, the file's style id), its own spacing
 * (`data-spacing`), its own indent (`data-indent`), its own tab stops (`data-tabs`), what its mark states
 * (`data-mark`), the file's list it is an item of (`data-list`), whether it names that list itself (`data-list-own`)
 * whether it is taken out of its style's list (`data-list-off`) and the way it is read (`dir`). All are read and written
 * back as they stand, so a save sends what the file said and what the person changed; what they look like is drawn over
 * the page and never saved.
 */
export const CmsParagraphFormatExtension = Extension.create<ParagraphFormatOptions>({
    name: 'cmsParagraphFormat',

    addOptions() {
        return { styles: () => new Map() };
    },

    addGlobalAttributes() {
        // Kept as its data- attribute, read and written back as it stands. The key is closed over: Tiptap hands
        // renderHTML the attribute bag alone.
        const attribute = (key: string, name: string) => ({
            default: null as string | null,
            parseHTML: (element: HTMLElement): string | null => element.getAttribute(name),
            renderHTML: (attrs: Record<string, unknown>): Record<string, string> =>
                typeof attrs[key] === 'string' && attrs[key] !== '' ? { [name]: attrs[key] } : {},
        });
        // One that is there or not, and says nothing more.
        const flag = (key: string, name: string) => ({
            default: false,
            parseHTML: (element: HTMLElement): boolean => element.hasAttribute(name),
            renderHTML: (attrs: Record<string, unknown>): Record<string, string> => attrs[key] === true ? { [name]: '' } : {},
        });
        return [{
            types: FORMATTED,
            attributes: {
                paragraphStyle: attribute('paragraphStyle', 'data-style'),
                ownSpacing: attribute('ownSpacing', 'data-spacing'),
                ownIndent: attribute('ownIndent', 'data-indent'),
                // The paragraph's OWN tab stops, as the file states them (its clears of the style's included); the
                // layout merges them over the style's, and a save writes back only these.
                ownTabs: attribute('ownTabs', 'data-tabs'),
                // Both halves of a split paragraph keep it, as in Word: each has a mark of the same look.
                paragraphMark: attribute('paragraphMark', MARK_ATTRIBUTE),
                // Both halves of a split item stay in its list, as in Word.
                fileList: attribute('fileList', LIST_ATTRIBUTE),
                listOwn: flag('listOwn', LIST_OWN_ATTRIBUTE),
                listOff: flag('listOff', LIST_OFF_ATTRIBUTE),
                ...directionAttributes(),
            },
        }];
    },

    addCommands() {
        return {
            setParagraphStyle: (styleId: string | null) => ({ tr, state, dispatch }) => {
                const style = this.options.styles().get(styleId ?? '');
                let changed = false;
                for (const { $from, $to } of state.selection.ranges) {
                    state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
                        if (!FORMATTED.includes(node.type.name)) return true;
                        const attrs = attributesOfStyle(node, styleId, style, isInTable(state.doc, pos));
                        tr.setNodeMarkup(pos, undefined, attrs);
                        node.descendants((run, at) => {
                            for (const mark of run.marks) {
                                const inherited = runInParagraph(mark.attrs['inherited'], node.attrs['inherited'], attrs['inherited']);
                                if (inherited === null || inherited === mark.attrs['inherited']) continue;
                                tr.addMark(pos + 1 + at, pos + 1 + at + run.nodeSize, mark.type.create({ ...mark.attrs, inherited }));
                            }
                        });
                        changed = true;
                        return false;
                    });
                }
                if (changed && dispatch) dispatch(tr);
                return changed;
            },
            setLineSpacing: (line: number | null) => ({ tr, state, dispatch }) => {
                let changed = false;
                // Range by range, as each selected cell is one of its own.
                for (const { $from, $to } of state.selection.ranges) state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
                    if (!FORMATTED.includes(node.type.name)) return true;
                    const now = readSpacing(node.attrs['ownSpacing'] as string | null) ?? {};
                    const { line: _line, ...rest } = now;
                    void _line;
                    const next = writeSpacing(line === null ? rest : { ...rest, line: { value: line, rule: 'auto' } });
                    tr.setNodeMarkup(pos, undefined, { ...node.attrs, ownSpacing: next });
                    changed = true;
                    return false;
                });
                if (changed && dispatch) dispatch(tr);
                return changed;
            },
            indentParagraph: (by: 1 | -1) => ({ tr, state, dispatch }) => {
                let changed = false;
                // Range by range: the cells of a column are not all that stands between its first and its last.
                for (const { $from, $to } of state.selection.ranges) state.doc.nodesBetween($from.pos, $to.pos, (node, pos, parent) => {
                    if (node.type.name === 'listItem') return false;
                    if (!FORMATTED.includes(node.type.name) || parent?.type.name === 'listItem') return true;
                    // From where it stands on the page, which its style may have set; what it states itself changes.
                    const side = startSide(node);
                    const now = paragraphIndent(node)?.[side] ?? 0;
                    const next = by > 0 ? now + INDENT_STEP_TWIPS : Math.min(now, Math.max(0, now - INDENT_STEP_TWIPS));
                    if (next === now) return false;
                    const own = readIndent(node.attrs['ownIndent'] as string | null) ?? {};
                    tr.setNodeMarkup(pos, undefined, { ...node.attrs, ownIndent: writeIndent({ ...own, [side]: next }) });
                    changed = true;
                    return false;
                });
                if (changed && dispatch) dispatch(tr);
                return changed;
            },
        };
    },

    addProseMirrorPlugins() {
        return [typeAsMarkPlugin(), levelChangePlugin(), ownListsPlugin(), new Plugin({
            props: {
                decorations: (state) => DecorationSet.create(state.doc, drawnFormat(state.doc)),
            },
        })];
    },
});
