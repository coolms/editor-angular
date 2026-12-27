import type { EditorToolbarNodeManifest } from './editor.types';

/** The tools the editor draws itself, which no profile contributes: a select, a number, a colour are no icon buttons. */
export type OwnTool = 'undo' | 'redo' | 'style' | 'styles' | 'family' | 'size' | 'ink' | 'highlight' | 'clear';

/** One tool of the toolbar row, and the group it stands with: a contributed button, or one of the editor's own. */
export type ToolbarEntry =
    | { readonly key: string; readonly group: string; readonly kind: 'node'; readonly node: EditorToolbarNodeManifest }
    | { readonly key: string; readonly group: string; readonly kind: OwnTool };

/** An editor narrower than this many pixels draws its tools for a finger: a phone, held either way up. */
export const NARROW_PX = 640;

/** One tool of a narrow editor with the gap after it, what stands between two groups, and the row's own edges, in pixels. */
const TOOL_PX = 44;
const BETWEEN_PX = 17;
const EDGES_PX = 8;

/**
 * A document's tools as Word has them: what is used most stands first, so what a row has no room for is what is used
 * least. A tool named nowhere here follows in the profile's own order.
 */
const DOCUMENT_ORDER: ReadonlyArray<readonly [group: string, keys: readonly string[]]> = [
    ['history', ['undo', 'redo']],
    ['style', ['style', 'styles']],
    ['font', ['family', 'size']],
    ['text', ['format:bold', 'format:italic', 'format:underline', 'format:strike']],
    ['colour', ['ink', 'highlight', 'clear']],
    ['list', ['block:bulletList', 'block:orderedList']],
    ['align', ['format:alignLeft', 'format:alignCenter', 'format:alignRight', 'format:alignJustify']],
    ['indent', ['format:indentIncrease', 'format:indentDecrease']],
    ['insert', ['format:link', 'media:insert', 'block:table']],
    ['heading', ['block:h1', 'block:h2', 'block:h3']],
];

/** What leads the row where it holds only a few tools. */
const MOST_USED: readonly string[] = [
    'format:bold', 'format:italic', 'format:underline', 'undo', 'redo', 'block:bulletList', 'block:orderedList', 'format:link',
    'block:h1', 'block:h2', 'media:insert', 'block:table',
];

export interface ToolbarOffer {
    /** The profile's buttons, in its own order. */
    readonly nodes: ReadonlyArray<EditorToolbarNodeManifest>;
    /** Whether a document is edited here, which has fonts and pages; a comment or a message has neither. */
    readonly document: boolean;
    /** Whether the document has paragraph styles to choose from. */
    readonly styles: boolean;
    /** The editor's own width; 0 before it is measured. */
    readonly width: number;
}

/** The toolbar's tools in the order they are drawn. The row decides how many of them it has room for. */
export function toolbarEntries({ nodes, document, styles, width }: ToolbarOffer): ToolbarEntry[] {
    const profile = nodes.map((node): ToolbarEntry => ({ key: node.id, group: node.group, kind: 'node', node }));
    const entries = document ? inOrder([...own(styles), ...profile], DOCUMENT_ORDER) : profile;
    const groups = entries.filter((entry, i) => entry.group !== entries[i - 1]?.group).length;
    const fits = entries.length * TOOL_PX + Math.max(0, groups - 1) * BETWEEN_PX + EDGES_PX <= width;

    return width > 0 && width < NARROW_PX && !fits ? inOrder(entries, [['first', MOST_USED]]) : entries;
}

function own(styles: boolean): ToolbarEntry[] {
    const kinds: readonly OwnTool[] = ['undo', 'redo', ...(styles ? (['style', 'styles'] as const) : []), 'family', 'size', 'ink', 'highlight', 'clear'];

    return kinds.map((kind) => ({ key: kind, group: kind, kind }));
}

/** The entries an order names, by it and in its groups, then every other as it stood. */
function inOrder(entries: readonly ToolbarEntry[], order: ReadonlyArray<readonly [string, readonly string[]]>): ToolbarEntry[] {
    const left = new Map(entries.map((entry) => [entry.key, entry]));
    const named = order.flatMap(([group, keys]) => keys.flatMap((key): ToolbarEntry[] => {
        const entry = left.get(key);
        left.delete(key);

        return entry === undefined ? [] : [{ ...entry, group }];
    }));

    return [...named, ...left.values()];
}
