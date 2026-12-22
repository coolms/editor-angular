import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { emptyParagraphLook, MARK_ATTRIBUTE, markStyles, typeAsMarkPlugin } from './paragraph-mark';
import { paragraphSpacing, readSpacing, spacingLook, writeSpacing, type ParagraphSpacing } from './paragraph-spacing';

/** The node types a paragraph's own format may sit on. */
const FORMATTED = ['paragraph', 'heading'];

/** Word's step for Increase and Decrease indent: half an inch, in twips. */
export const INDENT_STEP_TWIPS = 720;

/** A paragraph's own indent, `left:N right:N firstLine:N|hanging:N`, in twips, any part left out. */
export interface ParagraphIndent {
    readonly left?: number;
    readonly right?: number;
    readonly firstLine?: number;
    readonly hanging?: number;
}

const NUMBER = /^\d{1,5}$/;

/** The indent a value states, or null where it is not one this reads (first line and hanging are never both). */
export function readIndent(value: string | null | undefined): ParagraphIndent | null {
    if (typeof value !== 'string' || value.trim() === '') return null;
    const out: { left?: number; right?: number; firstLine?: number; hanging?: number } = {};
    for (const part of value.trim().split(/\s+/)) {
        const [key, number, extra] = part.split(':');
        if (extra !== undefined || !NUMBER.test(number ?? '')) return null;
        if (key === 'left' || key === 'right' || key === 'firstLine' || key === 'hanging') out[key] = Number(number);
        else return null;
    }
    return out.firstLine !== undefined && out.hanging !== undefined ? null : out;
}

/** The value of an indent, the parts it states in order; null for none. A left of 0 is stated: it overrides the style's. */
export function writeIndent(indent: ParagraphIndent): string | null {
    const parts = (['left', 'right', 'firstLine', 'hanging'] as const)
        .filter(key => indent[key] !== undefined)
        .map(key => `${key}:${indent[key]}`);
    return parts.length === 0 ? null : parts.join(' ');
}

/** The styles that draw a paragraph's own indent on the page; drawn, never saved. */
function indentStyles(indent: ParagraphIndent | null): string[] {
    const drawn: string[] = [];
    if (indent?.left !== undefined) drawn.push(`margin-left: ${indent.left / 20}pt`);
    if (indent?.right !== undefined) drawn.push(`margin-right: ${indent.right / 20}pt`);
    if (indent?.firstLine !== undefined) drawn.push(`text-indent: ${indent.firstLine / 20}pt`);
    if (indent?.hanging !== undefined) drawn.push(`text-indent: -${indent.hanging / 20}pt`);
    return drawn;
}

/** What a paragraph's spacing and own indent look like on the page: attributes that are drawn, never saved. */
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
 * (`data-spacing`), its own indent (`data-indent`), its own tab stops (`data-tabs`) and what its mark states
 * (`data-mark`). All are read and written back as they stand, so a save sends what the file said and what the person
 * changed; what they look like is drawn over the page and never saved.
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
            },
        }];
    },

    addCommands() {
        return {
            setParagraphStyle: (styleId: string | null) => ({ commands }) =>
                FORMATTED.map(type => commands.updateAttributes(type, { paragraphStyle: styleId })).some(Boolean),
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
                    const now = readIndent(node.attrs['ownIndent'] as string | null) ?? {};
                    const left = Math.max(0, (now.left ?? 0) + by * INDENT_STEP_TWIPS);
                    if (left === (now.left ?? 0)) return false;
                    tr.setNodeMarkup(pos, undefined, { ...node.attrs, ownIndent: writeIndent({ ...now, left }) });
                    changed = true;
                    return false;
                });
                if (changed && dispatch) dispatch(tr);
                return changed;
            },
        };
    },

    addProseMirrorPlugins() {
        return [typeAsMarkPlugin(), new Plugin({
            props: {
                decorations: (state) => {
                    const drawn: Decoration[] = [];
                    state.doc.descendants((node, pos, parent) => {
                        if (!FORMATTED.includes(node.type.name)) return true;
                        // A list lays its items out with the space the list has, so an item shows only its own.
                        const spacing = parent?.type.name === 'listItem' ? readSpacing(node.attrs['ownSpacing'] as string | null) : paragraphSpacing(node);
                        const look = paragraphFormatLook(spacing, readIndent(node.attrs['ownIndent'] as string | null), markStyles(emptyParagraphLook(node)));
                        if (look !== null) drawn.push(Decoration.node(pos, pos + node.nodeSize, look));
                        return false;
                    });
                    return DecorationSet.create(state.doc, drawn);
                },
            },
        })];
    },
});
