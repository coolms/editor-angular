import type { Node as PmNode } from '@tiptap/pm/model';

/** A paragraph's own spacing, `before:N after:N line:N:auto|exact|atLeast`, any part left out. */
export interface ParagraphSpacing {
    readonly before?: number;
    readonly after?: number;
    readonly line?: { readonly value: number; readonly rule: 'auto' | 'exact' | 'atLeast' };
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

/** What a paragraph's spacing shows after the file's style chain, as the server works it out; read, never saved. */
export const SHOWN_SPACING_ATTRIBUTE = 'data-shown-spacing';

/** Present where a paragraph drops its space beside a neighbour of its own style; read, never saved. */
export const SHOWN_CONTEXTUAL_ATTRIBUTE = 'data-shown-contextual';

/** What a shown spacing was worked out from: the element, its style and its own spacing. */
const source = (tag: string, style: unknown, own: unknown): string => JSON.stringify([tag, style ?? '', own ?? '']);

/** The attributes that hold a paragraph's shown spacing while a document is open; for drawing alone, never written back. */
export const shownSpacingAttributes = () => ({
    shownSpacing: {
        default: null as string | null,
        parseHTML: (element: HTMLElement): string | null => element.getAttribute(SHOWN_SPACING_ATTRIBUTE),
        renderHTML: (): Record<string, string> => ({}),
    },
    shownContextual: {
        default: false,
        parseHTML: (element: HTMLElement): boolean => element.hasAttribute(SHOWN_CONTEXTUAL_ATTRIBUTE),
        renderHTML: (): Record<string, string> => ({}),
    },
    shownSpacingFrom: {
        default: null as string | null,
        parseHTML: (element: HTMLElement): string | null => element.hasAttribute(SHOWN_SPACING_ATTRIBUTE)
            ? source(element.tagName, element.getAttribute('data-style'), element.getAttribute('data-spacing')) : null,
        renderHTML: (): Record<string, string> => ({}),
    },
});

/** The own spacing the shown one was worked out with; null where the node is no longer what it was worked out from. */
function countedOwn(node: PmNode): string | null {
    const from = node.attrs['shownSpacingFrom'] as string | null | undefined;
    if (typeof from !== 'string') return null;
    const [tag, style, counted] = JSON.parse(from) as [string, string, string];
    if (tag !== (node.type.name === 'heading' ? `H${String(node.attrs['level'])}` : 'P')) return null;
    // An editor that does not keep a paragraph's style or own spacing cannot change them either.
    return 'paragraphStyle' in node.attrs && style !== (node.attrs['paragraphStyle'] ?? '') ? null : counted;
}

/** Whether a paragraph drops its space beside a neighbour of its own style, as far as the file still says. */
export function isContextual(node: PmNode): boolean {
    return node.attrs['shownContextual'] === true && countedOwn(node) !== null;
}

/**
 * The spacing a paragraph or heading has on the page: what the file shows, with the paragraph's own spacing over it.
 *
 * The shown spacing holds only for what the server worked it out from. A paragraph given another style, or turned into
 * a heading, shows its own spacing alone; one whose own spacing changed takes the change over the shown value, and a
 * part it stated and states no more is no longer known. Read from the node each time, so an undo, a split and a move
 * need nothing of their own.
 */
export function paragraphSpacing(node: PmNode): ParagraphSpacing | null {
    const own = readSpacing(node.attrs['ownSpacing'] as string | null | undefined);
    const shown = readSpacing(node.attrs['shownSpacing'] as string | null | undefined);
    const counted = countedOwn(node);
    if (shown === null || counted === null) return own;
    if (!('ownSpacing' in node.attrs) || counted === (node.attrs['ownSpacing'] ?? '')) return shown;
    const before = readSpacing(counted) ?? {};
    const now = own ?? {};
    const part = <K extends keyof ParagraphSpacing>(key: K): Partial<ParagraphSpacing> =>
        now[key] !== undefined ? { [key]: now[key] } : before[key] !== undefined || shown[key] === undefined ? {} : { [key]: shown[key] };
    return { ...part('before'), ...part('after'), ...part('line') };
}

/**
 * How a paragraph's line spacing is drawn until the layout has measured its line, and where no layout runs: a multiple
 * is of the font's own line, about 1.2 of its size. A custom property, which the page's stylesheet reads on
 * `[data-stated-line]`: the line the layout measured stands over it there, as an inline line-height would not let it.
 */
function statedLine({ value, rule }: NonNullable<ParagraphSpacing['line']>): string {
    if (rule === 'exact') return `${value / 20}pt`;
    if (rule === 'atLeast') return `max(1.2em, ${value / 20}pt)`;
    return value === 240 ? 'normal' : String(Math.round(value * 5) / 1000);
}

/** The attributes that draw a paragraph's spacing, with any other style of it; null where there is nothing to draw. */
export function spacingLook(spacing: ParagraphSpacing | null, others: readonly string[] = []): Record<string, string> | null {
    const style = [
        spacing?.before === undefined ? '' : `margin-top: ${spacing.before / 20}pt`,
        spacing?.after === undefined ? '' : `margin-bottom: ${spacing.after / 20}pt`,
        spacing?.line === undefined ? '' : `--cms-stated-line: ${statedLine(spacing.line)}`,
        ...others,
    ].filter((s) => s !== '');
    if (style.length === 0) return null;
    return { style: style.join('; '), ...(spacing?.line === undefined ? {} : { 'data-stated-line': '' }) };
}
