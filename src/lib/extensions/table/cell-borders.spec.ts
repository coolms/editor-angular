import { Editor } from '@tiptap/core';
import Blockquote from '@tiptap/extension-blockquote';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import TableRow from '@tiptap/extension-table-row';
import { CellSelection } from '@tiptap/pm/tables';
import { CmsTable } from './table-node';
import { CmsTableRow } from './table-row';
import { CmsTableCell, CmsTableHeader } from './table-cell';
import { TestBed } from '@angular/core/testing';
import { CmsKeptFormat } from '../kept-format/kept-format';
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

        it('the text of a cell stands in its middle or at its bottom where the file says so, in a row more too', () => {
            editor = make('<table><tbody><tr><td data-cell-stands="center"><p>a</p></td><td data-cell-stands="bottom"><p>b</p></td><td data-cell-stands="both"><p>c</p></td>'
                + '<td><p>d<br>d</p><p>d</p></td></tr></tbody></table>');
            const page = document.createElement('div');
            page.innerHTML = '<style>.stands td { vertical-align: top; height: 200px }</style>';
            page.className = 'stands';
            page.append(editor.view.dom);
            document.body.append(page);
            /** The room over the text and under it, in the drawn cells of a row. */
            const room = (row: number): string[] => Array.from(editor.view.dom.querySelectorAll('tr')[row].cells, (cell) => {
                const box = cell.getBoundingClientRect(), text = cell.querySelector('p')!.getBoundingClientRect(), over = text.top - box.top, under = box.bottom - text.bottom;
                return Math.abs(over - under) < 24 ? 'middle' : over > under ? 'bottom' : 'top';
            });
            expect(room(0)).toEqual(['middle', 'bottom', 'top', 'top']);
            expect(editor.getHTML().match(/data-cell-stands="(center|bottom)"/g)?.length).toBe(2);
            expect(editor.getHTML(), 'nothing else is taken for a place').not.toContain('both');

            editor.commands.setTextSelection(4);
            editor.commands.addRowAfter();
            expect(room(1)).toEqual(['middle', 'bottom', 'top', 'top']);
            page.remove();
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

        describe('a row or a column more', () => {
            const LINES = 'top:4:auto:single bottom:4:auto:single';
            const open = (rows: string): void => {
                editor = new Editor({
                    extensions: [Document, Paragraph, Blockquote, Text, CmsTable, CmsTableRow, CmsTableCell, CmsTableHeader, CmsParagraphFormatExtension, CmsKeptFormat],
                    content: `<table><tbody>${rows}</tbody></table>`,
                });
            };
            const caretIn = (words: string): Editor => {
                let at = -1;
                editor.state.doc.descendants((node, pos) => { if (node.text === words) at = pos; });
                expect(at, words).toBeGreaterThan(0);
                editor.commands.setTextSelection(at);

                return editor;
            };
            const rows = (): HTMLTableRowElement[] => Array.from(new DOMParser().parseFromString(editor.getHTML(), 'text/html').querySelectorAll('tr'));
            /** The table as a person would tell it: each cell's text, with its size where it is not one by one. */
            const drawn = (): string[] => rows().map(row => Array.from(row.cells).map(cell =>
                `${cell.tagName === 'TH' ? '#' : ''}${cell.textContent}${cell.colSpan > 1 ? ` w${cell.colSpan}` : ''}${cell.rowSpan > 1 ? ` h${cell.rowSpan}` : ''}`).join('|'));

            const STYLED = '<tr data-height="30"><td><p>plain</p></td><td><p>also</p></td></tr>'
                + `<tr data-height="42"><td class="text-end" data-lines="top:4:000000:single right:0 bottom:0 left:0" data-cell-lines="${LINES}" data-shading="FFEE00">`
                + '<p data-style="First">x</p><p data-style="Last" data-spacing="before:60 after:60" data-mark="size:16 bold">last</p></td>'
                + '<td data-shading="00AAFF"><p>blue</p></td></tr>';

            it('takes the height of the row it is made from, and each cell the borders, fill, alignment and paragraph of the cell there', () => {
                for (const [command, of, place] of [
                    ['addRowAfter', 'last', 2], ['addRowBefore', 'last', 1],
                ] as const) {
                    open(STYLED);
                    caretIn('last').commands[command]();
                    expect(drawn(), command).toEqual(place === 2 ? ['plain|also', 'xlast|blue', '|'] : ['plain|also', '|', 'xlast|blue']);
                    const made = rows()[place];
                    expect(made.dataset['height'], `${command} at ${of}`).toBe('42');
                    const [first, second] = Array.from(made.cells);
                    expect([first.className, first.dataset['cellLines'], first.dataset['shading']], command).toEqual(['text-end', LINES, 'FFEE00']);
                    expect(second.dataset['shading'], command).toBe('00AAFF');
                    expect(first.children.length, 'one empty paragraph').toBe(1);
                    expect({ ...(first.firstElementChild as HTMLElement).dataset }, command).toEqual({ style: 'Last', spacing: 'before:60 after:60', mark: 'size:16 bold' });
                    const shown = editor.view.dom.querySelectorAll('tr')[place].cells[0];
                    expect(shown.style.backgroundColor, 'and is drawn so').toBe('rgb(255, 238, 0)');
                    expect(shown.style.borderTopStyle).toBe('solid');
                    editor.destroy();
                }
                open(STYLED);
                caretIn('plain').commands.addRowAfter();
                expect(rows()[1].dataset['height'], 'the row above, not the one below').toBe('30');
                expect(rows()[1].cells[0].dataset['shading']).toBeUndefined();
            });

            it('takes the cells of the column beside it, and states no width where not every column does', () => {
                for (const [command, place] of [['addColumnAfter', 1], ['addColumnBefore', 0]] as const) {
                    open(STYLED.replace('<td class="text-end"', '<td colwidth="120" class="text-end"'));
                    caretIn('last').commands[command]();
                    const made = rows()[1].cells[place];
                    expect([made.textContent, made.className, made.dataset['cellLines'], made.dataset['shading'], made.getAttribute('colwidth')], command)
                        .toEqual(['', 'text-end', LINES, 'FFEE00', null]);
                    expect((made.firstElementChild as HTMLElement).dataset['style']).toBe('Last');
                    expect(rows()[1].cells[1 - place].getAttribute('colwidth'), 'the other keeps its own').toBe('120');
                    expect(rows()[0].cells[place].dataset['shading'], 'each from its own row').toBeUndefined();
                    editor.destroy();
                }
                open(STYLED);
            });

            it('gives a column more its share of the table, which stays as wide as it was', () => {
                const widths = (): string[] => rows().map(row => Array.from(row.cells).map(cell => cell.getAttribute('colwidth') ?? '').join('|'));
                const THREE = '<tr><td colwidth="201"><p>a</p></td><td colwidth="200"><p>b</p></td><td colwidth="200"><p>c</p></td></tr>'
                    + '<tr><td colspan="2" colwidth="201,200"><p>over</p></td><td colwidth="200"><p>d</p></td></tr>';
                for (const [command, of, text] of [
                    ['addColumnBefore', 'a', ['|a|b|c', '|over w2|d']], ['addColumnAfter', 'a', ['a||b|c', 'over w3|d']],
                    ['addColumnBefore', 'c', ['a|b||c', 'over w2||d']], ['addColumnAfter', 'c', ['a|b|c|', 'over w2|d|']],
                ] as const) {
                    open(THREE);
                    caretIn(of).commands[command]();
                    expect(drawn(), `${command} at ${of}`).toEqual(text);
                    for (const row of widths()) {
                        const own = row.split(/[|,]/).map(Number);
                        expect(own, `${command} at ${of}`).toHaveLength(4);
                        expect(own.reduce((sum, width) => sum + width, 0), `${command} at ${of}: as wide as before`).toBe(601);
                        expect(Math.max(...own) - Math.min(...own), 'four alike').toBeLessThanOrEqual(2);
                    }
                    editor.destroy();
                }
                // As wide as the one it is made from; the others keep their measure to each other.
                open('<tr><td colwidth="400"><p>wide</p></td><td colwidth="100"><p>narrow</p></td></tr>');
                caretIn('narrow').commands.addColumnAfter();
                expect(widths()).toEqual(['333|84|83']);
                caretIn('narrow').commands.deleteColumn();
                expect(widths(), 'one less leaves the others alone').toEqual(['333|83']);
                editor.destroy();
                open('<tr><td><p>a</p></td><td><p>b</p></td></tr>');
                caretIn('a').commands.addColumnAfter();
                expect(widths(), 'none states one').toEqual(['||']);
            });

            it('has the merged cells of the row or column it is made from, and makes those that go on past it larger', () => {
                const MERGED = '<tr><td colspan="2"><p>a</p></td><td rowspan="2"><p>b</p></td></tr><tr><td><p>c</p></td><td><p>d</p></td></tr>'
                    + '<tr><td><p>e</p></td><td colspan="2"><p>f</p></td></tr>';
                for (const [command, of, expected] of [
                    ['addRowAfter', 'a', ['a w2|b h3', ' w2', 'c|d', 'e|f w2']],
                    ['addRowBefore', 'a', [' w2|', 'a w2|b h2', 'c|d', 'e|f w2']],
                    ['addRowAfter', 'c', ['a w2|b h2', 'c|d', '||', 'e|f w2']],
                    ['addRowBefore', 'e', ['a w2|b h2', 'c|d', '| w2', 'e|f w2']],
                    ['addRowAfter', 'e', ['a w2|b h2', 'c|d', 'e|f w2', '| w2']],
                    ['addRowAfter', 'b', ['a w2|b h2', 'c|d', '||', 'e|f w2']],
                    ['addColumnAfter', 'a', ['a w2||b h2', 'c|d|', 'e|f w3']],
                    ['addColumnBefore', 'f', ['a w3|b h2', 'c||d', 'e||f w2']],
                    ['addColumnAfter', 'c', ['a w3|b h2', 'c||d', 'e||f w2']],
                    ['addColumnBefore', 'd', ['a w3|b h2', 'c||d', 'e||f w2']],
                    ['addColumnAfter', 'd', ['a w2||b h2', 'c|d|', 'e|f w3']],
                    ['addColumnAfter', 'b', ['a w2|b h2| h2', 'c|d', 'e|f w2|']],
                    ['addColumnBefore', 'c', ['|a w2|b h2', '|c|d', '|e|f w2']],
                ] as const) {
                    open(MERGED);
                    caretIn(of).commands[command]();
                    expect(drawn(), `${command} at ${of}`).toEqual(expected);
                    editor.destroy();
                }
                open(MERGED);
            });

            it('is plain beside headings, and repeats on every page only above a row that does', () => {
                const HEAD = '<tr data-repeat-header><th data-shading="EEEEEE"><p>head</p></th><th><p>two</p></th></tr><tr><th><p>side</p></th><td><p>one</p></td></tr>';
                const repeats = (): boolean[] => rows().map(row => row.hasAttribute('data-repeat-header'));
                open(HEAD);
                caretIn('head').commands.addRowAfter();
                expect(drawn()).toEqual(['#head|#two', '|', '#side|one']);
                expect(rows()[1].cells[0].dataset['shading'], 'with the look of the heading, as in Word').toBe('EEEEEE');
                expect(repeats()).toEqual([true, false, false]);
                caretIn('head').commands.addRowBefore();
                expect(repeats(), 'the first rows, one after another').toEqual([true, true, false, false]);
                editor.destroy();
                open(HEAD);
                caretIn('side').commands.addRowAfter();
                expect(drawn(), 'a heading at the side goes on').toEqual(['#head|#two', '#side|one', '#|']);
                caretIn('side').commands.addColumnAfter();
                expect(drawn()).toEqual(['#head||#two', '#side||one', '#||']);
            });

            it('begins no table or quotation anew, and keeps what its file says of the one it is made from', () => {
                const [A, B] = ['0a1b2c3d4e5f', 'ffffffffffff'];
                open(`<tr data-keep="${A}"><td data-keep="${B}"><p>in</p><table><tbody><tr><td><p>nested</p></td></tr></tbody></table></td></tr>`);
                caretIn('in').commands.addRowAfter();
                caretIn('in').commands.addColumnAfter();
                const outer = rows().filter(row => row.parentElement?.closest('td') === null);
                expect(outer.map(row => row.dataset['keep'] ?? null)).toEqual([A, A]);
                expect(outer.map(row => Array.from(row.cells).map(cell => cell.dataset['keep'] ?? null))).toEqual([[B, B], [B, B]]);
                expect(outer[1].cells[0].innerHTML).toBe('<p></p>');
                editor.destroy();
                open('<tr><td><blockquote><p>said</p></blockquote></td></tr>');
                caretIn('said').commands.addRowAfter();
                expect(rows()[1].cells[0].innerHTML, 'after a quotation').toBe('<p></p>');
            });

            it('is what Tab in the last cell makes too, with the caret in it', () => {
                open(STYLED);
                caretIn('blue');
                editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
                expect(rows()).toHaveLength(3);
                expect(rows()[2].cells[0].dataset['shading']).toBe('FFEE00');
                editor.commands.insertContent('typed');
                expect(drawn()[2]).toBe('typed|');
            });
        });

        it("keeps the table's own borders as they came", () => {
            editor = make('<table data-table-lines="top:8:auto:single insideH:4:auto:single"><tbody><tr><td><p>a</p></td></tr></tbody></table>');
            expect(editor.getHTML()).toContain('data-table-lines="top:8:auto:single insideH:4:auto:single"');
        });
    });
});
