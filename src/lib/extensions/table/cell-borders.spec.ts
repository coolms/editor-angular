import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import TableRow from '@tiptap/extension-table-row';
import { CellSelection } from '@tiptap/pm/tables';
import { CmsTable } from './table-node';
import { CmsTableCell, CmsTableHeader } from './table-cell';
import { TestBed } from '@angular/core/testing';
import { CmsParagraphFormatExtension } from '../paragraph-format/paragraph-format-extension';
import { TABLE_BUBBLE_MENU_DATA, TableBubbleMenuComponent } from './table-bubble-menu.component';
import { readOwnLines, setCellBorders, setCellShading, sidesFor, writeOwnLines } from './cell-borders';

describe("a table cell's own borders and shading", () => {
    it('reads and writes the sides a cell states, an explicit none, and nothing else', () => {
        expect(readOwnLines('top:8:FF0000:double left:0')).toEqual({ top: { eighths: 8, color: 'FF0000', kind: 'double' }, left: { eighths: 0, color: 'auto', kind: 'single' } });
        expect(writeOwnLines({ left: { eighths: 0, color: 'auto', kind: 'single' }, top: { eighths: 4, color: 'auto', kind: 'single' } })).toBe('top:4:auto:single left:0');
        for (const bad of ['top:4', 'top:4:red:single', 'middle:4:000000:single', 'top:4:000000:url(x)x;']) expect(readOwnLines(bad), bad).toBeNull();
    });

    it('a preset names the sides of a cell by its place in the selection', () => {
        const corner = { top: true, left: true, bottom: false, right: false };
        expect(sidesFor('outside', corner)).toEqual(['top', 'left']);
        expect(sidesFor('inside', corner)).toEqual(['right', 'bottom']);
        expect(sidesFor('right', corner)).toEqual([]);
        expect(sidesFor('none', corner)).toEqual(['top', 'right', 'bottom', 'left']);
    });

    describe('in the editor', () => {
        let editor: Editor;
        const TABLE = '<table><tbody><tr><td><p>a</p></td><td><p>b</p></td></tr><tr><td><p>c</p></td><td><p>d</p></td></tr></tbody></table>';
        const make = (html: string): Editor => new Editor({ extensions: [Document, Paragraph, Text, CmsTable, TableRow, CmsTableCell, CmsTableHeader], content: html });
        const cellPositions = (): number[] => { const out: number[] = []; editor.state.doc.descendants((n, pos) => { if (n.type.name === 'tableCell') out.push(pos); }); return out; };
        const selectAll = (): void => { const [first, , , last] = cellPositions(); editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, first, last))); };
        afterEach(() => editor.destroy());

        it('outside borders on four cells set each corner cell its two outer sides, and nothing inside', () => {
            editor = make(TABLE);
            selectAll();
            setCellBorders(editor, 'outside', { eighths: 8, color: '00FF00', kind: 'single' });
            const html = editor.getHTML();
            expect(html).toContain('data-cell-lines="top:8:00FF00:single left:8:00FF00:single"');
            expect(html).toContain('data-cell-lines="right:8:00FF00:single bottom:8:00FF00:single"');
        });

        it('no borders is an explicit none on every side, and a side set later keeps the others', () => {
            editor = make(TABLE);
            editor.commands.setTextSelection(3);
            setCellBorders(editor, 'none');
            expect(editor.getHTML()).toContain('<td data-cell-lines="top:0 right:0 bottom:0 left:0">');
            setCellBorders(editor, 'top', { eighths: 4, color: 'auto', kind: 'dashed' });
            expect(editor.getHTML()).toContain('<td data-cell-lines="top:4:auto:dashed right:0 bottom:0 left:0">');
        });

        it('shading fills the selected cells, is drawn, and none takes it off; a colour that is no colour is refused', () => {
            editor = make(TABLE);
            selectAll();
            expect(setCellShading(editor, 'red')).toBe(false);
            setCellShading(editor, 'ffee00');
            expect(editor.getHTML().match(/data-shading="FFEE00"/g)?.length).toBe(4);
            expect((editor.view.dom.querySelector('td') as HTMLElement).style.backgroundColor).toBe('rgb(255, 238, 0)');
            setCellShading(editor, null);
            expect(editor.getHTML()).not.toContain('data-shading');
        });

        it("a cell's own line is drawn over the one the server resolved, and only on its side", () => {
            editor = make('<table><tbody><tr><td data-lines="top:4:000000:single right:4:000000:single bottom:4:000000:single left:4:000000:single" data-cell-lines="top:16:FF0000:single"><p>a</p></td></tr></tbody></table>');
            const td = editor.view.dom.querySelector('td') as HTMLElement;
            expect([td.style.borderTopColor, td.style.borderLeftColor]).toEqual(['rgb(255, 0, 0)', 'rgb(0, 0, 0)']);
        });

        it('the table menu offers borders and fill for a document only, and a preset chosen there sets them', () => {
            const menu = (forDocument: boolean): HTMLElement => {
                editor = new Editor({ extensions: [Document, Paragraph, Text, CmsTable, TableRow, CmsTableCell, CmsTableHeader, ...(forDocument ? [CmsParagraphFormatExtension] : [])], content: TABLE });
                TestBed.resetTestingModule();
                TestBed.configureTestingModule({ providers: [{ provide: TABLE_BUBBLE_MENU_DATA, useValue: { editor } }] });
                const fixture = TestBed.createComponent(TableBubbleMenuComponent);
                fixture.detectChanges();
                return fixture.nativeElement as HTMLElement;
            };
            expect(menu(false).querySelector('[data-test=table-borders]')).toBeNull();
            editor.destroy();
            const shown = menu(true);
            editor.commands.setTextSelection(3);
            const preset = shown.querySelector('[data-test=table-borders-preset]') as HTMLSelectElement;
            preset.value = 'all';
            preset.dispatchEvent(new Event('change'));
            expect(editor.getHTML()).toContain('<td data-cell-lines="top:4:000000:single right:4:000000:single bottom:4:000000:single left:4:000000:single">');
        });

        it("keeps the table's own borders as they came", () => {
            editor = make('<table data-table-lines="top:8:auto:single insideH:4:auto:single"><tbody><tr><td><p>a</p></td></tr></tbody></table>');
            expect(editor.getHTML()).toContain('data-table-lines="top:8:auto:single insideH:4:auto:single"');
        });
    });
});
