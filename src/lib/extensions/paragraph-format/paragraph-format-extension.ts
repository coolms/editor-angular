import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

/** The node types a paragraph's own format may sit on. */
const FORMATTED = ['paragraph', 'heading'];

/** Word's step for Increase and Decrease indent: half an inch, in twips. */
export const INDENT_STEP_TWIPS = 720;

/** A paragraph's own spacing, `before:N after:N line:N:auto|exact|atLeast`, any part left out. */
export interface ParagraphSpacing {
    readonly before?: number;
    readonly after?: number;
    readonly line?: { readonly value: number; readonly rule: 'auto' | 'exact' | 'atLeast' };
}

/** A paragraph's own indent, `left:N right:N firstLine:N|hanging:N`, in twips, any part left out. */
export interface ParagraphIndent {
    readonly left?: number;
    readonly right?: number;
    readonly firstLine?: number;
    readonly hanging?: number;
}

const NUMBER = /^\d{1,5}$/;

/** The spacing a value states, or null where it is not one this reads. */
export function readSpacing(value: string | null | undefined): ParagraphSpacing | null {
    if (typeof value !== 'string' || value.trim() === '') return null;
    const out: { before?: number; after?: number; line?: ParagraphSpacing['line'] } = {};
    for (const part of value.trim().split(/\s+/)) {
        const [key, number, rule] = part.split(':');
        if (!NUMBER.test(number ?? '')) return null;
        if ((key === 'before' || key === 'after') && rule === undefined) out[key] = Number(number);
        else if (key === 'line' && (rule === 'auto' || rule === 'exact' || rule === 'atLeast')) out.line = { value: Number(number), rule };
        else return null;
    }
    return out;
}

/** The value of a spacing, the parts it states in order; null for none. */
export function writeSpacing(spacing: ParagraphSpacing): string | null {
    const parts = [
        spacing.before === undefined ? null : `before:${spacing.before}`,
        spacing.after === undefined ? null : `after:${spacing.after}`,
        spacing.line === undefined ? null : `line:${spacing.line.value}:${spacing.line.rule}`,
    ].filter((p): p is string => p !== null);
    return parts.length === 0 ? null : parts.join(' ');
}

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

/** What a paragraph's own spacing and indent look like on the page; drawn, never saved. */
export function paragraphFormatStyle(spacing: ParagraphSpacing | null, indent: ParagraphIndent | null): string | null {
    const drawn: string[] = [];
    if (spacing?.before !== undefined) drawn.push(`margin-top: ${spacing.before / 20}pt`);
    if (spacing?.after !== undefined) drawn.push(`margin-bottom: ${spacing.after / 20}pt`);
    if (spacing?.line !== undefined) {
        const { value, rule } = spacing.line;
        drawn.push(rule === 'auto' ? `line-height: ${Math.round((value / 240) * 1000) / 1000}`
            : rule === 'exact' ? `line-height: ${value / 20}pt` : `line-height: max(1.15em, ${value / 20}pt)`);
    }
    if (indent?.left !== undefined) drawn.push(`margin-left: ${indent.left / 20}pt`);
    if (indent?.right !== undefined) drawn.push(`margin-right: ${indent.right / 20}pt`);
    if (indent?.firstLine !== undefined) drawn.push(`text-indent: ${indent.firstLine / 20}pt`);
    if (indent?.hanging !== undefined) drawn.push(`text-indent: -${indent.hanging / 20}pt`);
    return drawn.length === 0 ? null : drawn.join('; ');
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
 * (`data-spacing`) and its own indent (`data-indent`) and its own tab stops (`data-tabs`). All four are read and written back as they stand, so a save
 * sends what the file said and what the person changed; what they look like is drawn over the page and never saved.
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
        return [new Plugin({
            props: {
                decorations: (state) => {
                    const drawn: Decoration[] = [];
                    state.doc.descendants((node, pos) => {
                        if (!FORMATTED.includes(node.type.name)) return true;
                        const style = paragraphFormatStyle(readSpacing(node.attrs['ownSpacing'] as string | null), readIndent(node.attrs['ownIndent'] as string | null));
                        if (style !== null) drawn.push(Decoration.node(pos, pos + node.nodeSize, { style }));
                        return false;
                    });
                    return DecorationSet.create(state.doc, drawn);
                },
            },
        })];
    },
});
