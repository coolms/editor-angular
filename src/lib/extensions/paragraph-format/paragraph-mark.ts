import { Mark, type Node as PmNode, type Schema } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { safeFamily, type InheritedRunValues } from '../../inherited-run-values';

/** What a paragraph's mark states itself (Word's `w:pPr/w:rPr`), as tokens: `size:16 bold font:Times_New_Roman`. */
export const MARK_ATTRIBUTE = 'data-mark';

const SIZE = /^\d{1,4}(?:\.5)?$/;

/**
 * The look a mark's tokens state: its size in points, its weight, its slant and its Latin font, whose name is written
 * with `_` for each space. Null where the tokens state none of these. A token this does not draw (the sizes and fonts
 * of other scripts) is kept with the attribute and passed over here.
 */
export function readMark(value: unknown): InheritedRunValues | null {
    if (typeof value !== 'string' || value.trim() === '') return null;
    const tokens = new Map(value.trim().split(/\s+/).map((token): [string, string] => {
        const at = token.indexOf(':');
        return at < 0 ? [token, ''] : [token.slice(0, at), token.slice(at + 1)];
    }));
    const size = tokens.get('size') ?? '';
    const look: InheritedRunValues = {
        fontFamily: safeFamily((tokens.get('font') ?? tokens.get('fontHAnsi') ?? '').replace(/_/g, ' ')),
        fontSize: SIZE.test(size) && Number(size) > 0 ? Number(size) : null,
        color: null,
        bold: tokens.has('bold'),
        italic: tokens.has('italic'),
    };
    return look.fontFamily === null && look.fontSize === null && !look.bold && !look.italic ? null : look;
}

/** The look of an EMPTY paragraph or heading, which is as tall as its mark; null for one with content or no mark. */
export function emptyParagraphLook(node: PmNode): InheritedRunValues | null {
    return node.isTextblock && node.content.size === 0 ? readMark(node.attrs['paragraphMark']) : null;
}

/** The styles that draw an empty paragraph in its mark's look; drawn, never saved. */
export function markStyles(look: InheritedRunValues | null): string[] {
    if (look === null) return [];
    return [
        look.fontFamily === null ? '' : `font-family: "${look.fontFamily}"`,
        look.fontSize === null ? '' : `font-size: ${look.fontSize}pt`,
        look.bold ? 'font-weight: 700' : '',
        look.italic ? 'font-style: italic' : '',
    ].filter((style) => style !== '');
}

/** The look as the marks text typed into the paragraph takes. */
function typedMarks(schema: Schema, look: InheritedRunValues): readonly Mark[] {
    const { coolmsTextStyle, bold, italic } = schema.marks;
    return Mark.setFrom([
        ...(coolmsTextStyle !== undefined && (look.fontFamily !== null || look.fontSize !== null)
            ? [coolmsTextStyle.create({ fontFamily: look.fontFamily, fontSize: look.fontSize })] : []),
        ...(bold !== undefined && look.bold ? [bold.create()] : []),
        ...(italic !== undefined && look.italic ? [italic.create()] : []),
    ]);
}

/**
 * Text typed into an empty paragraph takes its mark's look, as in Word, so a line does not change size at the first
 * letter. The marks are only what is typed next: a person who turns bold off there, or picks another size, has that.
 */
export function typeAsMarkPlugin(): Plugin {
    return new Plugin({
        appendTransaction: (_transactions, _before, state) => {
            if (state.storedMarks !== null || !state.selection.empty) return null;
            const look = emptyParagraphLook(state.selection.$from.parent);
            const marks = look === null ? [] : typedMarks(state.schema, look);
            return marks.length === 0 ? null : state.tr.setStoredMarks(marks);
        },
    });
}
