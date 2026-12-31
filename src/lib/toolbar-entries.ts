import type { EditorToolbarNodeManifest } from './editor.types';

/** What the "..." menu says beside a field, which has no words of its own. */
const SAYS: Partial<Record<OwnTool, string>> = { style: 'Paragraph style', family: 'Font', size: 'Font size', ink: 'Text colour', highlight: 'Highlight' };

/** The tools the editor draws itself, which no profile contributes: a select, a number, a colour are no icon buttons. */
export type OwnTool = 'undo' | 'redo' | 'style' | 'styles' | 'family' | 'size' | 'ink' | 'highlight' | 'clear';

/** One tool of the toolbar row, and the group it stands with: a contributed button, or one of the editor's own. */
export type ToolbarEntry =
    | { readonly key: string; readonly group: string; readonly kind: 'node'; readonly node: EditorToolbarNodeManifest; /** Said beside its picture: its label, or a shorter word. */ readonly words?: true | string }
    | { readonly key: string; readonly group: string; readonly kind: 'line'; readonly nodes: readonly EditorToolbarNodeManifest[]; readonly says: string }
    | { readonly key: string; readonly group: string; readonly kind: OwnTool; readonly says: string };

/** An editor narrower than this many pixels draws its tools for a finger: a phone, held either way up. */
export const NARROW_PX = 640;

/** One tool of a narrow editor with the gap after it, what stands between two groups, and the row's own edges, in pixels. */
const TOOL_PX = 44;
const BETWEEN_PX = 17;
const EDGES_PX = 8;

/** A tab over a document's tools: which tools stand on it, in what groups and order, and which groups leave the row first. */
export interface ToolbarTabOf<Entry> {
    readonly name: 'home' | 'insert' | 'layout' | 'view';
    readonly label: string;
    readonly entries: readonly Entry[];
    readonly leaves: readonly string[];
}

/**
 * A document's tools as Word has them. Home holds what is used all the time; where a row has no room the rare ones leave it
 * first, and undo, bold and italic last. A tool named nowhere here stands on Insert when it puts something into the text (its
 * group says so), else at the end of Home.
 */
const DOCUMENT_TABS: ReadonlyArray<Omit<ToolbarTabOf<never>, 'entries'> & { readonly order: ReadonlyArray<readonly [group: string, keys: readonly string[]]> }> = [
    {
        name: 'home', label: 'Home', leaves: ['more', 'heading', 'script', 'indent', 'line', 'align', 'list', 'colour', 'font', 'style'],
        order: [
            ['history', ['undo', 'redo']],
            ['style', ['style', 'styles']],
            ['font', ['family', 'size']],
            ['text', ['format:bold', 'format:italic', 'format:underline', 'format:strike']],
            ['colour', ['ink', 'highlight', 'clear']],
            ['list', ['block:bulletList', 'block:orderedList']],
            ['align', ['format:align', 'format:alignLeft', 'format:alignCenter', 'format:alignRight', 'format:alignJustify']],
            ['line', ['line']],
            ['indent', ['format:indentIncrease', 'format:indentDecrease']],
            ['script', ['format:superscript', 'format:subscript']],
            ['heading', ['block:h1', 'block:h2', 'block:h3']],
        ],
    },
    {
        name: 'insert', label: 'Insert', leaves: ['more', 'file', 'note'],
        order: [
            ['insert', ['block:table', 'media:insert', 'format:link']],
            ['page', ['block:pageBreak']],
            ['note', ['block:footnote', 'format:math']],
            ['file', ['meta:importMarkdown']],
        ],
    },
    { name: 'layout', label: 'Layout', leaves: [], order: [] },
    { name: 'view', label: 'View', leaves: [], order: [['source', ['meta:source']]] },
];

/** Tools whose picture would have to be guessed: on a tab they say their name beside it, or a word that is enough there. */
const WITH_WORDS: Readonly<Record<string, true | string>> = { 'block:pageBreak': true, 'block:footnote': 'Footnote', 'meta:importMarkdown': true, 'meta:source': true };

/** The groups of a profile whose tools put something into the text. */
const PUTS_IN: readonly string[] = ['block', 'media', 'insert', 'template'];

/** What leads the row where it holds only a few tools. */
const MOST_USED: readonly string[] = [
    'format:bold', 'format:italic', 'format:underline', 'undo', 'redo', 'block:bulletList', 'block:orderedList', 'format:link',
    'block:h1', 'block:h2', 'media:insert', 'block:table',
];

export interface ToolbarOffer {
    /** The profile's buttons, in its own order. */
    readonly nodes: ReadonlyArray<EditorToolbarNodeManifest>;
    /** The editor's own width; 0 before it is measured. */
    readonly width: number;
}

/** The line spacings a profile contributes, one button each: they would all have one drawing, so on a tab they are one list. */
const setsLine = (node: EditorToolbarNodeManifest): boolean => node.id.startsWith('format:lineSpacing');

const contributed = (node: EditorToolbarNodeManifest): ToolbarEntry => ({ key: node.id, group: node.group, kind: 'node', node });
const onTab = (node: EditorToolbarNodeManifest): ToolbarEntry => ({ ...contributed(node), ...(Object.hasOwn(WITH_WORDS, node.id) ? { words: WITH_WORDS[node.id] } : {}) });

/**
 * The tools of a document on their tabs, each on one of them. It `has` the editor's own tools (the source of a file has none of
 * them) and paragraph styles to choose from, or not. A tab without tools is there all the same: the editor's owner may fill it.
 */
export function documentTabs(nodes: ReadonlyArray<EditorToolbarNodeManifest>, has: { readonly own: boolean; readonly styles: boolean }): ToolbarTabOf<ToolbarEntry>[] {
    const lines = nodes.filter(setsLine);
    const offered: ToolbarEntry[] = [
        ...(has.own ? own(has.styles) : []), ...nodes.filter((node) => !setsLine(node)).map(onTab),
        ...(lines.length > 0 ? [{ key: 'line', group: 'line', kind: 'line', nodes: lines, says: 'Line spacing' } as const] : []),
    ];
    const named = new Set(DOCUMENT_TABS.flatMap((tab) => tab.order.flatMap(([, keys]) => keys)));
    const others = offered.filter((entry) => !named.has(entry.key));
    const putsIn = (entry: ToolbarEntry): boolean => PUTS_IN.includes(entry.group);

    return DOCUMENT_TABS.map(({ name, label, leaves, order }) => {
        const more = name === 'home' ? others.filter((entry) => !putsIn(entry)) : name === 'insert' ? others.filter(putsIn) : [];
        const mine = offered.filter((entry) => order.some(([, keys]) => keys.includes(entry.key)));

        return { name, label, leaves, entries: [...inOrder(mine, order), ...more.map((entry): ToolbarEntry => ({ ...entry, group: 'more' }))] };
    });
}

/** The tools of an editor without tabs (a message, a comment) in the order they are drawn. The row decides how many of them it has room for. */
export function toolbarEntries({ nodes, width }: ToolbarOffer): ToolbarEntry[] {
    const entries = nodes.map(contributed);
    const groups = entries.filter((entry, i) => entry.group !== entries[i - 1]?.group).length;
    const fits = entries.length * TOOL_PX + Math.max(0, groups - 1) * BETWEEN_PX + EDGES_PX <= width;

    return width > 0 && width < NARROW_PX && !fits ? inOrder(entries, [['first', MOST_USED]]) : entries;
}

function own(styles: boolean): ToolbarEntry[] {
    const kinds: readonly OwnTool[] = ['undo', 'redo', ...(styles ? (['style', 'styles'] as const) : []), 'family', 'size', 'ink', 'highlight', 'clear'];

    return kinds.map((kind) => ({ key: kind, group: kind, kind, says: SAYS[kind] ?? '' }));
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
