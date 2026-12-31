import type { EditorToolbarNodeManifest } from './editor.types';
import { documentTabs, toolbarEntries, type ToolbarEntry } from './toolbar-entries';

const nodes = (...ids: string[]): EditorToolbarNodeManifest[] => ids.map((id) => ({ id, group: id.split(':')[0] }) as EditorToolbarNodeManifest);
const WORD = nodes(
    'block:h1', 'block:h2', 'block:h3', 'block:bulletList', 'block:orderedList', 'block:table', 'block:footnote', 'block:pageBreak',
    'format:bold', 'format:italic', 'format:underline', 'format:link', 'format:strike', 'format:superscript', 'format:align', 'format:indentIncrease',
    'media:insert', 'own:tool', 'block:own',
);
const CHAT = nodes('block:bulletList', 'block:orderedList', 'format:bold', 'format:strike', 'format:link');
const keys = (entries: readonly ToolbarEntry[]): string[] => entries.map((entry) => entry.key);

/** The tools of a document on tabs, as in Word. */
describe('the tabs over a document', () => {
    const on = (styles = true, given = WORD): Record<string, string[]> => Object.fromEntries(documentTabs(given, { own: true, styles }).map((tab) => [tab.name, keys(tab.entries)]));

    it('hold on Home what is used all the time, on Insert what is put into the text', () => {
        expect(on()).toEqual({
            home: [
                'undo', 'redo', 'style', 'styles', 'family', 'size', 'format:bold', 'format:italic', 'format:underline', 'format:strike', 'ink', 'highlight', 'clear',
                'block:bulletList', 'block:orderedList', 'format:align', 'format:indentIncrease', 'format:superscript', 'block:h1', 'block:h2', 'block:h3', 'own:tool',
            ],
            insert: ['block:table', 'media:insert', 'format:link', 'block:pageBreak', 'block:footnote', 'block:own'],
            layout: [],
            view: [],
        });
        expect(on(true, nodes('meta:source'))['view']).toEqual(['meta:source']);
        expect(on(true, nodes('meta:importMarkdown'))['insert'], 'it puts a text in').toEqual(['meta:importMarkdown']);
    });

    it('have the line spacings as one list, after the alignment', () => {
        const lines = ['format:lineSpacing1', 'format:lineSpacing115', 'format:lineSpacing15', 'format:lineSpacing2'];
        const [home, ...others] = documentTabs([...WORD, ...nodes(...lines)], { own: true, styles: true });
        expect(keys(home.entries).slice(15, 18)).toEqual(['format:align', 'line', 'format:indentIncrease']);
        expect(home.entries.flatMap((entry) => (entry.kind === 'line' ? [entry.group, ...entry.nodes.map((node) => node.id)] : []))).toEqual(['line', ...lines]);
        expect(home.leaves.filter((group) => ['line', 'align'].includes(group)), 'the list is wide: the alignment stays longer than it').toEqual(['line', 'align']);
        expect(others.flatMap((tab) => keys(tab.entries)).filter((key) => key.includes('line'))).toEqual([]);
        expect(keys(toolbarEntries({ nodes: nodes(...lines), width: 0 })), 'an editor without tabs has its buttons').toEqual(lines);
    });

    it('have every tool on exactly one of them, and the styles only where the document has some', () => {
        const all = Object.values(on()).flat();
        expect(new Set(all).size).toBe(all.length);
        expect(all.length).toBe(WORD.length + 9);
        expect(Object.values(on(false)).flat()).toHaveLength(WORD.length + 7);
        expect(documentTabs(WORD, { own: false, styles: true }).flatMap((tab) => tab.entries), 'the source has none of the own').toHaveLength(WORD.length);
    });

    it('let undo, bold and italic leave the row last: their groups are named nowhere, and every other group of Home is', () => {
        const [home] = documentTabs(WORD, { own: true, styles: true });
        const groups = [...new Set(home.entries.map((entry) => entry.group))];
        expect(groups.filter((group) => !home.leaves.includes(group))).toEqual(['history', 'text']);
    });

    it('say the name of a tool whose picture would have to be guessed', () => {
        const words = documentTabs(WORD, { own: true, styles: true }).flatMap((tab) => tab.entries).flatMap((entry) => (entry.kind === 'node' && entry.words ? [[entry.key, entry.words]] : []));
        expect(words).toEqual([['block:pageBreak', true], ['block:footnote', 'Footnote']]);
    });
});

/** The one row of an editor without tabs: in its profile's order, a phone's most used first. */
describe('the tools of the toolbar row', () => {
    it('are the profile\'s alone, in its own order', () => {
        for (const width of [0, 360, 1200]) expect(keys(toolbarEntries({ nodes: CHAT, width })), String(width)).toEqual(CHAT.map((node) => node.id));
    });

    it('lead with the most used on a narrow screen that cannot hold them all', () => {
        expect(keys(toolbarEntries({ nodes: WORD, width: 360 })).slice(0, 6)).toEqual([
            'format:bold', 'format:italic', 'format:underline', 'block:bulletList', 'block:orderedList', 'format:link',
        ]);
        expect(keys(toolbarEntries({ nodes: WORD, width: 640 }))[0], 'not narrow').toBe('block:h1');
        // Five tools of 40, their gaps, one separator and the edges: 245 hold them all, less does not.
        const first = (width: number): string => keys(toolbarEntries({ nodes: CHAT, width }))[0];
        expect([first(245), first(244), first(208)]).toEqual(['block:bulletList', 'format:bold', 'format:bold']);
    });

    it('lose none at any width: each is there once', () => {
        const all = keys(toolbarEntries({ nodes: WORD, width: 0 })).sort();
        expect(new Set(all).size).toBe(WORD.length);
        for (const width of [40, 200, 360, 639, 640, 2000]) expect(keys(toolbarEntries({ nodes: WORD, width })).sort(), String(width)).toEqual(all);
    });
});
