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
