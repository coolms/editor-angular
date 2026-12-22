import { Extension } from '@tiptap/core';
import type { Node as PmNode } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { documentIndents, documentSpacings, endStatesItsSpace, isList, LIST_ITEM } from './document-format';
import { LIST_ATTRIBUTE, LIST_OFF_ATTRIBUTE, LIST_OWN_ATTRIBUTE, ownListsPlugin } from './file-list';
import { levelChangePlugin } from './list-level';
import { outerListsOf } from './outer-lists';
import { paragraphIndent, readIndent, writeIndent, type ParagraphIndent } from './paragraph-indent';
import { emptyParagraphLook, MARK_ATTRIBUTE, markStyles, typeAsMarkPlugin } from './paragraph-mark';
import { readSpacing, spacingLook, writeSpacing, type ParagraphSpacing } from './paragraph-spacing';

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

/** Where an item's text starts: a stated distance from the page's own margin, and list steps past it. */
interface TextLeft {
    readonly pt: number;
    readonly steps: number;
}

/**
 * The format of a document as decorations: drawn, never saved. An item's left indent moves the item, so its marker
 * goes with it, and its first line starts at its text, whose marker the browser hangs beside it.
 */
function drawnFormat(doc: PmNode): Decoration[] {
    const spacings = documentSpacings(doc);
    const indents = documentIndents(doc);
    const lefts = new Map<PmNode, TextLeft>();
    const drawn: Decoration[] = [];
    const draw = (node: PmNode, pos: number, look: Record<string, string> | null): void => {
        if (look !== null) drawn.push(Decoration.node(pos, pos + node.nodeSize, look));
    };
    doc.descendants((node, pos, parent) => {
        const outer = (parent === null ? undefined : lefts.get(parent)) ?? { pt: 0, steps: 0 };
        if (isList(node)) {
            lefts.set(node, { pt: outer.pt, steps: outer.steps + outerListsOf(node).length });
            draw(node, pos, endStatesItsSpace(node, pos, spacings) ? { style: 'margin-bottom: 0' } : null);
        } else if (node.type.name === LIST_ITEM) {
            // The left indent of its paragraph, where it is known, stands in place of the list's step.
            const twips = indents.get(pos + 1)?.left;
            const left = twips === undefined ? null : twips / 20;
            lefts.set(node, left === null ? { pt: outer.pt, steps: outer.steps + 1 } : { pt: left, steps: 0 });
            draw(node, pos, left === null ? null
                : { style: `margin-left: calc(${left - outer.pt}pt + ${-(outer.steps + 1)} * var(--cms-list-step, 1.5em))` });
        }
        if (!FORMATTED.includes(node.type.name)) return true;
        const indent = indents.get(pos) ?? null;
        const shown = parent?.type.name !== LIST_ITEM ? indent : indent?.right === undefined ? null : { right: indent.right };
        draw(node, pos, paragraphFormatLook(spacings.get(pos) ?? null, shown, markStyles(emptyParagraphLook(node))));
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

/**
 * A paragraph's own format from a Word file: its paragraph style (`data-style`, the file's style id), its own spacing
 * (`data-spacing`), its own indent (`data-indent`), its own tab stops (`data-tabs`), what its mark states
 * (`data-mark`), the file's list it is an item of (`data-list`), whether it names that list itself (`data-list-own`)
 * and whether it is taken out of its style's list (`data-list-off`). All are read and written back as they stand, so a save sends what the file said and what the
 * person changed; what they look like is drawn over the page and never saved.
 */
export const CmsParagraphFormatExtension = Extension.create({
    name: 'cmsParagraphFormat',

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
            },
        }];
    },

    addCommands() {
        return {
            // A style chosen anew brings its list with it, as in Word, also where the old one's was taken off.
            setParagraphStyle: (styleId: string | null) => ({ commands }) =>
                FORMATTED.map(type => commands.updateAttributes(type, { paragraphStyle: styleId, listOff: false })).some(Boolean),
            setLineSpacing: (line: number | null) => ({ tr, state, dispatch }) => {
                let changed = false;
                state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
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
                state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos, parent) => {
                    if (node.type.name === 'listItem') return false;
                    if (!FORMATTED.includes(node.type.name) || parent?.type.name === 'listItem') return true;
                    // From where it stands on the page, which its style may have set; what it states itself changes.
                    const now = paragraphIndent(node)?.left ?? 0;
                    const left = by > 0 ? now + INDENT_STEP_TWIPS : Math.min(now, Math.max(0, now - INDENT_STEP_TWIPS));
                    if (left === now) return false;
                    const own = readIndent(node.attrs['ownIndent'] as string | null) ?? {};
                    tr.setNodeMarkup(pos, undefined, { ...node.attrs, ownIndent: writeIndent({ ...own, left }) });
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
