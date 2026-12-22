import { Extension } from '@tiptap/core';

/**
 * What a run shows where it sets nothing itself, as the server resolved it through Word's chain (document defaults,
 * paragraph style, character style). A paragraph or heading declares it for its runs; a character-styled run declares
 * its own, which wins over the paragraph's.
 */
export interface InheritedRunValues {
    readonly fontFamily: string | null;
    /** Points. */
    readonly fontSize: number | null;
    /** `#RRGGBB`. */
    readonly color: string | null;
    readonly bold: boolean;
    readonly italic: boolean;
}

/** The attribute the server writes the inherited values in, as JSON. */
export const INHERITED_ATTRIBUTE = 'data-inherited';

/** A family name the page may put in a style: letters, digits, spaces and hyphens, nothing a style could break out on. */
const SAFE_FAMILY = /^[A-Za-z0-9 -]{1,64}$/;
const HEX = /^#?([0-9A-Fa-f]{6})$/;

/** The name, trimmed, where the page may put it in a style; null where it may not. */
export function safeFamily(name: unknown): string | null {
    return typeof name === 'string' && SAFE_FAMILY.test(name.trim()) && name.trim() !== '' ? name.trim() : null;
}

/** The family a run shows for Latin text: the `ascii` slot, else `hAnsi`; null when neither is a safe name. */
function familyOf(slots: unknown): string | null {
    const s = (slots ?? {}) as { ascii?: unknown; hAnsi?: unknown };
    return safeFamily(s.ascii) ?? safeFamily(s.hAnsi);
}

/** The values the attribute declares, each checked; null when it is absent or not the server's JSON. */
export function parseInherited(raw: string | null | undefined): InheritedRunValues | null {
    if (!raw) return null;
    let json: unknown;
    try {
        json = JSON.parse(raw);
    } catch {
        return null;
    }
    if (json === null || typeof json !== 'object' || Array.isArray(json)) return null;
    const v = json as { fontFamily?: unknown; fontSize?: unknown; color?: unknown; bold?: unknown; italic?: unknown };
    const size = typeof v.fontSize === 'number' && Number.isFinite(v.fontSize) && v.fontSize >= 1 && v.fontSize <= 409 ? v.fontSize : null;
    const hex = typeof v.color === 'string' ? HEX.exec(v.color.trim()) : null;
    return {
        fontFamily: familyOf(v.fontFamily),
        fontSize: size,
        color: hex ? '#' + hex[1].toUpperCase() : null,
        bold: v.bold === true,
        italic: v.italic === true,
    };
}

/**
 * The values as custom properties, which the editor's stylesheet reads on `[data-inherited]`. Custom properties, not
 * the properties themselves: a run's own inline style on the same element then always wins over what it inherits.
 */
export function inheritedStyle(values: InheritedRunValues | null): string {
    if (values === null) return '';
    return [
        values.fontFamily !== null ? `--cms-inherited-font-family: "${values.fontFamily}"` : '',
        values.fontSize !== null ? `--cms-inherited-font-size: ${values.fontSize}pt` : '',
        values.color !== null ? `--cms-inherited-color: ${values.color}` : '',
        // Only when on: off is the block's fallback, and a run inside a bold or italic mark keeps that mark's look.
        values.bold ? '--cms-inherited-font-weight: 700' : '',
        values.italic ? '--cms-inherited-font-style: italic' : '',
    ].filter(Boolean).join('; ');
}

/**
 * Keeps the inherited values the server declares on paragraphs, headings and character-styled runs, and shows them.
 * The attribute is kept as it was read, so a save writes back exactly what came; what the editor shows is the checked
 * reading of it.
 */
export const InheritedRunValuesExtension = Extension.create({
    name: 'inheritedRunValues',

    addGlobalAttributes() {
        return [{
            types: ['paragraph', 'heading', 'coolmsTextStyle'],
            attributes: {
                inherited: {
                    default: null,
                    parseHTML: (el: HTMLElement) => el.getAttribute(INHERITED_ATTRIBUTE),
                    renderHTML: (attrs: { inherited?: string | null }) => {
                        if (!attrs.inherited) return {};
                        const style = inheritedStyle(parseInherited(attrs.inherited));
                        return style === ''
                            ? { [INHERITED_ATTRIBUTE]: attrs.inherited }
                            : { [INHERITED_ATTRIBUTE]: attrs.inherited, style };
                    },
                },
            },
        }];
    },
});
