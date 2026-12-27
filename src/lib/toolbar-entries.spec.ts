import type { EditorToolbarNodeManifest } from './editor.types';
import { toolbarEntries, type ToolbarEntry, type ToolbarOffer } from './toolbar-entries';

/** The order of the toolbar's tools: a document's as in Word, a message's as its profile says, a phone's most used first. */
describe('the tools of the toolbar row', () => {
    const nodes = (...ids: string[]): EditorToolbarNodeManifest[] => ids.map((id) => ({ id, group: id.split(':')[0] }) as EditorToolbarNodeManifest);
    const WORD = nodes(
        'block:h1', 'block:h2', 'block:h3', 'block:bulletList', 'block:orderedList', 'block:table', 'block:footnote',
        'format:bold', 'format:italic', 'format:underline', 'format:link', 'format:strike', 'format:superscript', 'format:alignLeft', 'format:indentIncrease',
        'media:insert', 'own:tool',
    );
    const CHAT = nodes('block:bulletList', 'block:orderedList', 'format:bold', 'format:strike', 'format:link');
    const offer = (over: Partial<ToolbarOffer> = {}): ToolbarOffer => ({ nodes: WORD, document: true, styles: true, width: 1200, ...over });
    const keys = (entries: readonly ToolbarEntry[]): string[] => entries.map((entry) => entry.key);

    it('stand as in Word in a document, and what the order does not name follows as the profile has it', () => {
        expect(keys(toolbarEntries(offer()))).toEqual([
            'undo', 'redo', 'style', 'styles', 'family', 'size', 'format:bold', 'format:italic', 'format:underline', 'format:strike', 'ink', 'highlight', 'clear',
            'block:bulletList', 'block:orderedList', 'format:alignLeft', 'format:indentIncrease', 'format:link', 'media:insert', 'block:table',
            'block:h1', 'block:h2', 'block:h3', 'block:footnote', 'format:superscript', 'own:tool',
        ]);
    });

    it('keep the groups together, so a separator stands between two of them and nowhere else', () => {
        for (const width of [0, 360, 1200]) {
            const groups = toolbarEntries(offer({ width })).map((entry) => entry.group);
            const runs = groups.filter((group, i) => group !== groups[i - 1]);
            if (width !== 360) expect(runs.length, String(width)).toBe(new Set(runs).size);
        }
        expect(toolbarEntries(offer()).filter((entry) => entry.group === 'text').map((entry) => entry.key))
            .toEqual(['format:bold', 'format:italic', 'format:underline', 'format:strike']);
    });

    it('offer the paragraph styles only where the document has some', () => {
        expect(keys(toolbarEntries(offer({ styles: false })))).not.toEqual(expect.arrayContaining(['style']));
        expect(keys(toolbarEntries(offer({ styles: false })))).not.toContain('styles');
    });

    it('are the profile\'s alone, in its own order, where no document is edited', () => {
        for (const width of [0, 360, 1200]) {
            expect(keys(toolbarEntries({ nodes: CHAT, document: false, styles: true, width })), String(width)).toEqual(CHAT.map((node) => node.id));
        }
    });

    it('lead with the most used on a narrow screen that cannot hold them all', () => {
        expect(keys(toolbarEntries(offer({ width: 360 }))).slice(0, 8)).toEqual([
            'format:bold', 'format:italic', 'format:underline', 'undo', 'redo', 'block:bulletList', 'block:orderedList', 'format:link',
        ]);
        expect(keys(toolbarEntries({ nodes: CHAT, document: false, styles: false, width: 200 }))[0]).toBe('format:bold');
        expect(keys(toolbarEntries(offer({ width: 640 })))[0], 'not narrow').toBe('undo');
        // Five tools of 40, their gaps, one separator and the edges: 245 hold them all, less does not.
        const first = (width: number): string => keys(toolbarEntries({ nodes: CHAT, document: false, styles: false, width }))[0];
        expect([first(245), first(244), first(208)]).toEqual(['block:bulletList', 'format:bold', 'format:bold']);
    });

    it('lose none at any width: each is there once', () => {
        const all = keys(toolbarEntries(offer())).sort();
        expect(new Set(all).size).toBe(WORD.length + 9);
        for (const width of [0, 40, 200, 360, 639, 640, 2000]) {
            expect(keys(toolbarEntries(offer({ width }))).sort(), String(width)).toEqual(all);
        }
    });
});
