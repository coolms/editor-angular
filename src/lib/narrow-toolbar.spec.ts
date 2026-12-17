import type { EditorToolbarNodeManifest } from './editor.types';
import { restOf, rowOf, type ToolbarSlot } from './narrow-toolbar';

/** The toolbar of a narrow screen: one row, the most used buttons first, and every other one in its menu. */
describe('the toolbar on a narrow screen', () => {
    const node = (id: string): EditorToolbarNodeManifest => ({ id, group: id.split(':')[0] }) as EditorToolbarNodeManifest;
    const nodes = (key: string, ...ids: string[]): ToolbarSlot => ({ key, kind: 'nodes', nodes: ids.map(node) });
    const DOCUMENT: ToolbarSlot[] = [
        nodes('block', 'block:h1', 'block:h2', 'block:h3', 'block:bulletList', 'block:orderedList', 'block:table', 'block:footnote'),
        nodes('format', 'format:bold', 'format:italic', 'format:underline', 'format:link', 'format:strike', 'format:alignLeft'),
        { key: 'font', kind: 'font' },
        nodes('meta', 'meta:source'),
    ];
    const ids = (slots: readonly ToolbarSlot[]): string[] => slots.flatMap(s => (s.kind === 'nodes' ? s.nodes.map(n => n.id) : [s.key]));

    it('holds what fits beside the menu\'s button, the most used first', () => {
        expect(rowOf(DOCUMENT, 360).map(n => n.id)).toEqual([
            'format:bold', 'format:italic', 'format:underline', 'block:bulletList', 'block:orderedList', 'format:link', 'block:h1',
        ]);
    });

    it('loses no button at any width: each is in the row or in the menu, once, with the font controls', () => {
        const all = [...ids(DOCUMENT)].sort();
        for (const width of [0, 40, 200, 320, 360, 412, 639]) {
            const row = rowOf(DOCUMENT, width);
            expect([...row.map(n => n.id), ...ids(restOf(DOCUMENT, row))].sort(), String(width)).toEqual(all);
        }
    });

    it('keeps the menu in the toolbar\'s own order, without empty groups', () => {
        expect(ids(restOf(DOCUMENT, rowOf(DOCUMENT, 360)))).toEqual([
            'block:h2', 'block:h3', 'block:table', 'block:footnote', 'format:strike', 'format:alignLeft', 'font', 'meta:source',
        ]);
    });

    it('a short toolbar that fits whole needs no menu, and keeps its order', () => {
        const chat = [nodes('format', 'format:strike', 'format:bold')];
        const row = rowOf(chat, 320);
        expect(row.map(n => n.id)).toEqual(['format:strike', 'format:bold']);
        expect(restOf(chat, row)).toEqual([]);
    });
});
