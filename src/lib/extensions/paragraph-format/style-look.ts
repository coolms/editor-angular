import type { Node as PmNode } from '@tiptap/pm/model';
import { isShownAlign } from './paragraph-align';

/**
 * A paragraph style of a Word file, as the server lists it, with the look of a paragraph of it that states nothing
 * itself. The look is worked out by the server through the file's own chain, in the words a paragraph of the page has
 * it in; a server that says none leaves a style with its name alone.
 */
export interface DocumentParagraphStyle {
    readonly id: string;
    readonly name: string;
    /** Whether a paragraph of the document has it. */
    readonly inUse?: boolean;
    readonly tabs?: string;
    /** The file's default paragraph style (`w:default="1"`), which a paragraph with no style of its own takes. */
    readonly default?: boolean;
    /** What its runs show, as `data-inherited` holds it. */
    readonly inherited?: Readonly<Record<string, unknown>>;
    readonly shownSpacing?: string;
    readonly shownIndent?: string;
    readonly shownAlign?: string;
    /** Whether it drops its space beside a neighbour of its own style. */
    readonly shownContextual?: boolean;
}

/** The styles by their ids; the one a paragraph with none of its own takes also under the empty id. */
export function stylesById(styles: readonly DocumentParagraphStyle[]): ReadonlyMap<string, DocumentParagraphStyle> {
    const byId = new Map(styles.map((style) => [style.id, style]));
    const taken = styles.find((style) => style.default === true);
    return taken === undefined ? byId : byId.set('', taken);
}

/**
 * What a paragraph or heading takes with a style chosen for it: the style, its list, and what a paragraph of it shows,
 * so that the page has the look at once and not only after the file is opened again. The own spacing, indent and
 * alignment of the paragraph stay, and are drawn over the style's.
 *
 * A style whose look nothing says changes the name alone, and leaves the letters as they were. In a table the spacing
 * is left open: the table has a say in it there, which the list of styles does not know.
 */
export function attributesOfStyle(node: PmNode, styleId: string | null, style: DocumentParagraphStyle | undefined, inTable: boolean): Record<string, unknown> {
    // A style chosen anew brings its list with it, as in Word, also where the old one's was taken off.
    const attrs: Record<string, unknown> = { ...node.attrs, paragraphStyle: styleId, listOff: false };
    if (style?.inherited === undefined) return attrs;

    // Worked out from the style alone: whatever the paragraph states itself stands over it.
    const from = JSON.stringify([node.type.name === 'heading' ? `H${String(node.attrs['level'])}` : 'P', styleId ?? '', '']);
    const spacing = inTable ? undefined : style.shownSpacing;
    return {
        ...attrs,
        inherited: JSON.stringify(style.inherited),
        shownSpacing: spacing ?? null,
        shownSpacingFrom: spacing === undefined ? null : from,
        shownContextual: spacing !== undefined && style.shownContextual === true,
        // A style that names no indent stands at the margin.
        shownIndent: style.shownIndent ?? 'left:0',
        shownIndentFrom: from,
        shownAlign: isShownAlign(style.shownAlign) ? style.shownAlign : null,
        shownAlignFrom: from,
    };
}

type Values = Readonly<Record<string, unknown>>;

const isValues = (value: unknown): value is Values => value !== null && typeof value === 'object' && !Array.isArray(value);

function valuesOf(raw: unknown): Values | null {
    try {
        const values: unknown = typeof raw === 'string' ? JSON.parse(raw) : null;
        return isValues(values) ? values : null;
    } catch {
        return null;
    }
}

/** Each value the run had from the old look becomes the one of the new; one that differs is its own and stays. */
function followed(run: Values, was: Values, now: Values): Values {
    const next = Object.entries(run).map(([key, value]): [string, unknown] => {
        const [old, latest] = [was[key], now[key]];
        if (latest === undefined) return [key, value];
        if (JSON.stringify(value) === JSON.stringify(old)) return [key, latest];
        return [key, isValues(value) && isValues(old) && isValues(latest) ? followed(value, old, latest) : value];
    });
    return Object.fromEntries(next);
}

/**
 * What a run with a character style shows once its paragraph has another look: a link takes the size of the new style
 * and keeps its own colour. All three as `data-inherited` holds them. The server worked the run's values out through the
 * old paragraph style and does not say which came from where, so a value both had is taken for the paragraph's.
 */
export function runInParagraph(run: unknown, was: unknown, now: unknown): string | null {
    const [values, old, latest] = [valuesOf(run), valuesOf(was), valuesOf(now)];
    return values === null || old === null || latest === null ? null : JSON.stringify(followed(values, old, latest));
}
