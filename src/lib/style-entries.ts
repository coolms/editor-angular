import type { SidePanelEntry, SidePanelMode } from '@coolms/ui-client';
import { isShownAlign, type ShownAlign } from './extensions/paragraph-format/paragraph-align';
import type { DocumentParagraphStyle } from './extensions/paragraph-format/style-look';
import { parseInherited, type InheritedRunValues } from './inherited-run-values';

/** A paragraph style as the side panel shows it: its name, what it looks like in words, and what its sample is drawn with. */
export interface StyleEntry extends SidePanelEntry {
    /** Null where the server says nothing of the style's look: the sample is then plain. */
    readonly look: InheritedRunValues | null;
    /** The sample's font as a style takes it. */
    readonly family: string | null;
    /** The sample's size in pixels: the style's own, within what the mode has room for. */
    readonly sizes: Readonly<Record<SidePanelMode, number>>;
}

const LARGEST: Readonly<Record<SidePanelMode, number>> = { tiles: 28, list: 18, icons: 18 };
/** Smaller than this no sample is read. */
const SMALLEST = 9;
const PX_PER_PT = 96 / 72;

const STANDS: Readonly<Record<ShownAlign, string | null>> = { left: null, center: 'centred', right: 'on the right', justify: 'justified' };

/** The file's styles in its own order, those the document uses first and under a heading of their own. */
export function styleEntriesOf(styles: readonly DocumentParagraphStyle[], defaultSizePt: number | null): StyleEntry[] {
    const both = styles.some((style) => style.inUse === true) && styles.some((style) => style.inUse !== true);
    const group = (style: DocumentParagraphStyle): string => style.inUse === true ? 'In this document' : 'Other styles';
    const entries = styles.map((style): StyleEntry => {
        const look = style.inherited === undefined ? null : parseInherited(JSON.stringify(style.inherited));
        const px = (look?.fontSize ?? defaultSizePt ?? 11) * PX_PER_PT;
        const size = (mode: SidePanelMode): number => Math.min(LARGEST[mode], Math.max(SMALLEST, Math.round(px)));
        const says = saysOf(look, style.shownAlign);
        return {
            id: style.id,
            name: style.name,
            ...(says === '' ? {} : { says }),
            ...(both ? { group: group(style) } : {}),
            look,
            family: look?.fontFamily == null ? null : `"${look.fontFamily}"`,
            sizes: { tiles: size('tiles'), list: size('list'), icons: size('icons') },
        };
    });
    const used = new Set(styles.filter((style) => style.inUse === true).map((style) => style.id));
    return both ? [...entries.filter((entry) => used.has(entry.id)), ...entries.filter((entry) => !used.has(entry.id))] : entries;
}

/** "Georgia 18, bold, centred": what a person would say of the style. */
function saysOf(look: InheritedRunValues | null, align: string | undefined): string {
    if (look === null) return '';
    const letters = [look.fontFamily, look.fontSize].filter((part) => part !== null).join(' ');
    return [letters, look.bold ? 'bold' : '', look.italic ? 'italic' : '', isShownAlign(align) ? STANDS[align] ?? '' : '']
        .filter((part) => part !== '').join(', ');
}
