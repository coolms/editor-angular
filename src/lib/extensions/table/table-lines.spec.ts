import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { Table } from '@tiptap/extension-table';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import { setRowHeight } from './table-commands';
import { CmsTableRow } from './table-row';
import { CoolmsEditorComponent } from '../../editor.component';
import { EDITOR_MANIFEST_PROVIDER, type EditorToolbarNodeManifest } from '../../editor.types';
import { provideCoolmsEditor } from '../../providers/provide-coolms-editor';
import { cellLinesStyle } from './table-lines';
import { readSpacing, spacingLook } from '../paragraph-format/paragraph-spacing';
import { lineBoxKey } from '../../pagination/pagination-extension';

describe("a table from a file: its cells' lines, margins and spacing", () => {
    it('are drawn side by side as stated; a side without a line gives way to its neighbour', () => {
        expect(cellLinesStyle('top:4:FF0000:single right:0 bottom:12:auto:double left:8:00ff00:dashed')).toBe(
            'border-top: max(1px, 0.5pt) solid #FF0000; border-right: none; border-bottom: max(1px, 1.5pt) double black; border-left: max(1px, 1pt) dashed #00ff00',
        );
    });

    it('are not drawn from a value that does not state all four, or states anything else', () => {
        for (const value of [
            '', 'top:4:000000:single', 'right:0 top:0 bottom:0 left:0', 'top:4 right:0 bottom:0 left:0',
            'top:4:red;position:fixed:single right:0 bottom:0 left:0', 'top:4:000000:url(x) right:0 bottom:0 left:0',
        ]) {
            expect(cellLinesStyle(value), value).toBeNull();
        }
    });

    it('reads a paragraph\'s spacing in points, and nothing that is not spacing', () => {
        const look = (value: string): string | undefined => spacingLook(readSpacing(value))?.['style'];
        expect(look('before:0 after:160 line:259:auto')).toBe('margin-top: 0pt; margin-bottom: 8pt; --cms-stated-line: 1.295');
        expect(look('before:0 after:0 line:240:auto')).toBe('margin-top: 0pt; margin-bottom: 0pt; --cms-stated-line: normal');
        expect(look('before:20 after:0 line:280:exact')).toBe('margin-top: 1pt; margin-bottom: 0pt; --cms-stated-line: 14pt');
        expect(look('before:0 after:0 line:300:atLeast')).toBe('margin-top: 0pt; margin-bottom: 0pt; --cms-stated-line: max(1.2em, 15pt)');
        for (const value of ['', 'before:0 after:0 line:240:url(x)', 'before:0;color:red after:0']) {
            expect(readSpacing(value), value).toBeNull();
        }
    });

    describe('in the editor', () => {
        const TABLE: EditorToolbarNodeManifest = {
            id: 'block:table', group: 'block', priority: 60, icon: 'table', label: 'Table', actionType: 'tiptap.insertTable',
            actionParams: {}, extensions: ['table', 'tableRow', 'tableHeader', 'tableCell'], stateKeys: [],
        };
        const DOC = '<table><tbody><tr>'
            + '<td data-lines="top:8:0000FF:single right:0 bottom:0 left:0"><p>Stated</p></td><td><p>Not stated</p></td>'
            + '</tr></tbody></table>';
        let fixture: ComponentFixture<CoolmsEditorComponent>;

        beforeEach(() => {
            TestBed.configureTestingModule({
                providers: [
                    provideHttpClient(), provideHttpClientTesting(), provideCoolmsEditor(),
                    { provide: EDITOR_MANIFEST_PROVIDER, useValue: { getProfile: () => ({ contributors: [TABLE], allowedWidgets: [] }) } },
                ],
            });
        });
        afterEach(() => fixture.nativeElement.remove());

        async function mountWith(doc: string): Promise<HTMLElement[]> {
            fixture?.nativeElement.remove();
            fixture = TestBed.createComponent(CoolmsEditorComponent);
            document.body.appendChild(fixture.nativeElement as HTMLElement);
            fixture.componentRef.setInput('profile', 'document');
            fixture.componentInstance.content.set(doc);
            fixture.detectChanges();
            await settle();
            return cells();
        }
        async function mount(readOnly: boolean): Promise<HTMLElement[]> {
            fixture = TestBed.createComponent(CoolmsEditorComponent);
            document.body.appendChild(fixture.nativeElement as HTMLElement);
            fixture.componentRef.setInput('profile', 'document');
            fixture.componentRef.setInput('readOnly', readOnly);
            fixture.componentInstance.content.set(DOC);
            fixture.detectChanges();
            await settle();
            return cells();
        }
        async function settle(): Promise<void> {
            for (let i = 0; i < 4; i++) {
                await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
                fixture.detectChanges();
            }
        }
        const cells = (): HTMLElement[] => [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('td')];
        const top = (cell: HTMLElement): string => `${getComputedStyle(cell).borderTopStyle} ${getComputedStyle(cell).borderTopColor}`;

        it('shows them while the document is read; a cell that states none, in a table with lines, has none', async () => {
            const [stated, plain] = await mount(true);
            expect(top(stated)).toBe('solid rgb(0, 0, 255)');
            expect(getComputedStyle(stated).borderBottomStyle).toBe('none');
            expect(getComputedStyle(plain).borderTopStyle).toBe('none');
        });

        it('shows them while it is edited too, and a table with lines has no guide lines at all', async () => {
            const [stated, plain] = await mount(false);
            expect(top(stated)).toBe('solid rgb(0, 0, 255)');
            expect(getComputedStyle(plain).borderTopStyle).toBe('none');
        });

        it('gives a table from a file the margins of its cells, Word\'s where the file says none', async () => {
            const [stated] = await mount(false);
            expect([getComputedStyle(stated).paddingTop, getComputedStyle(stated).paddingLeft]).toEqual(['0px', '7.2px']);
            const [own] = await mountWith('<table data-cell-margin-twips="60" data-cell-margin-horizontal-twips="150"><tbody><tr><td><p>x</p></td></tr></tbody></table>');
            expect([getComputedStyle(own).paddingTop, getComputedStyle(own).paddingLeft]).toEqual(['4px', '10px']);
        });

        it('keeps the guide lines on a table from a file with no line at all, and a table written here as it was', async () => {
            const [bare] = await mountWith('<table data-border-eighths="0"><tbody><tr><td data-lines="top:0 right:0 bottom:0 left:0"><p>x</p></td></tr></tbody></table>');
            expect(getComputedStyle(bare).borderTopStyle).toBe('dashed');
            const [written] = await mountWith('<table><tbody><tr><td><p>x</p></td></tr></tbody></table>');
            expect([getComputedStyle(written).borderTopStyle, getComputedStyle(written).paddingTop]).toEqual(['dashed', '6px']);
        });

        it('draws the table\'s own line on a cell that states none', async () => {
            const [cell] = await mountWith('<table data-border-eighths="8" data-border-color="FF0000"><tbody><tr><td><p>x</p></td></tr></tbody></table>');
            expect(top(cell)).toBe('solid rgb(255, 0, 0)');
        });

        it('spaces a paragraph in a cell as its file says, and writes none of it back', async () => {
            const [cell] = await mountWith('<table data-cell-margin-twips="0"><tbody><tr><td><p data-shown-spacing="before:120 after:0 line:360:auto">x</p></td></tr></tbody></table>');
            const p = cell.querySelector('p') as HTMLElement;
            expect([getComputedStyle(p).marginTop, getComputedStyle(p).marginBottom]).toEqual(['8px', '0px']);
            expect(p.style.getPropertyValue('--cms-stated-line')).toBe('1.8');
            expect(p.hasAttribute('data-stated-line')).toBe(true);
            // Until the layout has measured the line the stated one is drawn (1.5 of a font line); then the measured one is.
            expect(Number.parseFloat(getComputedStyle(p).lineHeight)).toBeCloseTo(1.8 * Number.parseFloat(getComputedStyle(p).fontSize), 1);
            const view = (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap.view;
            let at = -1;
            view.state.doc.descendants((node, pos) => { if (node.type.name === 'paragraph' && at < 0) at = pos; });
            view.dispatch(view.state.tr.setMeta(lineBoxKey, [{ pos: at, heightPx: 37 }]));
            expect(getComputedStyle(cell.querySelector('p') as HTMLElement).lineHeight).toBe('37px');
            const editor = (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;
            expect(editor.getHTML()).not.toMatch(/data-shown-spacing|style="[^"]*(margin|padding|border)/);
        });

        it('draws a row at least as tall as its stated height, as the layout counts it, and writes back only the height', async () => {
            // As dessert.docx's rows: a stated height (w:trHeight) over one line of text that alone is shorter.
            const line = '<p data-shown-spacing="before:0 after:0 line:240:auto">';
            const [stated, plain] = await mountWith('<table data-cell-margin-twips="0"><tbody>'
                + '<tr data-height="60"><td>' + line + 'x</p></td></tr><tr><td>' + line + 'y</p></td></tr></tbody></table>');
            const rowOf = (cell: HTMLElement): HTMLElement => cell.closest('tr') as HTMLElement;
            expect(rowOf(stated).getBoundingClientRect().height).toBeGreaterThanOrEqual(80);
            expect(rowOf(plain).getBoundingClientRect().height).toBeLessThan(40);
            const editor = (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;
            expect(editor.getHTML()).toContain('data-height="60"');
            expect(editor.getHTML()).not.toMatch(/<tr[^>]*style=/);
        });

        it('draws a stated row height in a table written here too, and a taller row stays as tall as its text', async () => {
            const [stated] = await mountWith('<table><tbody><tr data-height="60"><td><p>x</p></td></tr></tbody></table>');
            expect((stated.closest('tr') as HTMLElement).getBoundingClientRect().height).toBeGreaterThanOrEqual(80);
            const [tall] = await mountWith('<table><tbody><tr data-height="1"><td><p>one</p><p>two</p><p>three</p></td></tr></tbody></table>');
            expect((tall.closest('tr') as HTMLElement).getBoundingClientRect().height).toBeGreaterThan(30);
        });

        it('draws a floating table with no space of its own, and a table in the text with its space', async () => {
            const [cell] = await mountWith('<table><tbody><tr><td><p>x</p></td></tr></tbody></table>');
            const table = cell.closest('table') as HTMLElement;
            expect(getComputedStyle(table).marginBottom).not.toBe('0px');
            // As the float plugin marks it once the page is laid out: on the table view's wrapper, or on the table.
            (table.closest('.tableWrapper') ?? table).setAttribute('data-floating', '');
            expect([getComputedStyle(table).marginTop, getComputedStyle(table).marginBottom]).toEqual(['0px', '0px']);
        });

        it('draws a table from a file with no space of its own, as Word does and as the layout counts it', async () => {
            const [fromFile] = await mountWith('<table data-cell-margin-twips="0"><tbody><tr><td><p>x</p></td></tr></tbody></table>');
            const table = fromFile.closest('table') as HTMLElement;
            expect([getComputedStyle(table).marginTop, getComputedStyle(table).marginBottom]).toEqual(['0px', '0px']);
            const [written] = await mountWith('<table><tbody><tr><td><p>x</p></td></tr></tbody></table>');
            expect(getComputedStyle(written.closest('table') as HTMLElement).marginBottom, 'a table written here keeps its space').not.toBe('0px');
            const editor = (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;
            expect(editor.getHTML()).not.toMatch(/data-from-file/);
        });

        it('never writes them back', async () => {
            await mount(true);
            const editor = (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;
            expect(editor.getHTML()).toContain('Stated');
            expect(editor.getHTML()).not.toMatch(/data-lines|style="[^"]*border/);
        });
    });
});

describe('the height rule of a table row', () => {
    let editor: Editor;
    let sheet: HTMLStyleElement;
    const open = (rows: string): HTMLElement => {
        editor = new Editor({
            extensions: [Document, Paragraph, Text, Table, CmsTableRow, TableCell, TableHeader],
            content: `<table><tbody>${rows}</tbody></table>`,
        });
        document.body.append(editor.view.dom);
        return editor.view.dom;
    };
    const heights = (): number[] => [...editor.view.dom.querySelectorAll('tr')].map((row) => Math.round(row.getBoundingClientRect().height));
    const row = (attributes: string, text = 'one'): string => `<tr ${attributes}><td><p>${text}</p><p>two</p></td><th><p>x</p></th></tr>`;

    beforeEach(() => {
        sheet = document.createElement('style');
        sheet.textContent = 'table { border-collapse: collapse } td, th { padding: 0 } td p, th p { margin: 0; line-height: 20px }';
        document.head.append(sheet);
    });
    afterEach(() => {
        editor.view.dom.remove();
        editor.destroy();
        sheet.remove();
    });

    it('is kept and written back, and one Word does not have is dropped', () => {
        open(row('data-height="15" data-row-rule="exact"') + row('data-height="15" data-row-rule="auto"') + row('data-height="15" data-row-rule="tight"'));
        const saved = [...new DOMParser().parseFromString(editor.getHTML(), 'text/html').querySelectorAll('tr')].map((tr) => tr.outerHTML.replace(/>.*/, '>'));
        expect(saved).toEqual(['<tr data-row-rule="exact" data-height="15">', '<tr data-row-rule="auto" data-height="15">', '<tr data-height="15">']);
        expect(editor.getHTML()).not.toContain('cms-exact-cell');
    });

    it('keeps an exact row at its height, a floor grows, and a row sized to its content ignores the height', () => {
        open(row('data-height="15" data-row-rule="exact"') + row('data-height="15"') + row('data-height="60" data-row-rule="auto"') + row('data-height="60"'));
        expect(heights()).toEqual([20, 40, 40, 80]);
        const cut = editor.view.dom.querySelector('.cms-exact-cell') as HTMLElement;
        expect([cut.scrollHeight, cut.getBoundingClientRect().height]).toEqual([40, 20]);
    });

    it('is typed in like any other row', () => {
        const dom = open(row('data-height="15" data-row-rule="exact"', 'a'));
        const text = dom.querySelector('.cms-exact-cell p')?.firstChild as Text;
        text.data = 'ab';
        (editor.view as unknown as { domObserver: { flush(): void } }).domObserver.flush();
        expect(editor.getText()).toContain('ab');
        editor.commands.setTextSelection(4);
        editor.commands.insertContent('<p>new</p>');
        expect([dom.querySelectorAll('.cms-exact-cell').length, dom.querySelectorAll('td .cms-exact-cell > p').length, heights()[0]]).toEqual([2, 3, 20]);
    });

    it('follows a change of the rule, there and back', () => {
        open(row('data-height="15" data-row-rule="exact"'));
        const rule = (heightRule: string | null): void => {
            const tr = editor.state.doc.nodeAt(1);
            editor.view.dispatch(editor.state.tr.setNodeMarkup(1, undefined, { ...tr?.attrs, heightRule }));
        };
        rule(null);
        expect(heights()).toEqual([40]);
        rule('exact');
        expect(heights()).toEqual([20]);
    });

    it('leaves a cell that reaches into a row which may grow whole', () => {
        const dom = open('<tr data-height="15" data-row-rule="exact"><td rowspan="2"><p>1</p><p>2</p><p>3</p></td><td><p>a</p><p>b</p></td></tr><tr><td><p>c</p></td></tr>');
        const [tall, short] = [...dom.querySelectorAll('td')].map((cell) => cell.querySelector('.cms-exact-cell') !== null);
        expect([tall, short]).toEqual([false, true]);
        expect(heights().reduce((sum, height) => sum + height, 0)).toBe(60);
    });

    it('boxes a cell over two rows while both are exact, and lets it out when the lower one no longer is', () => {
        const dom = open('<tr data-height="15" data-row-rule="exact"><td rowspan="2"><p>1</p><p>2</p><p>3</p></td><td><p>a</p></td></tr><tr data-height="15" data-row-rule="exact"><td><p>c</p></td></tr>');
        const seen = (): [boolean, number] => [dom.querySelector('td')?.querySelector('.cms-exact-cell') !== null, heights().reduce((sum, height) => sum + height, 0)];
        expect(seen()).toEqual([true, 40]);
        const lower = 1 + (editor.state.doc.nodeAt(1)?.nodeSize ?? 0);
        const rule = (heightRule: string | null): void =>
            editor.view.dispatch(editor.state.tr.setNodeMarkup(lower, undefined, { ...editor.state.doc.nodeAt(lower)?.attrs, heightRule }));
        rule(null);
        expect(seen()).toEqual([false, 60]);
        rule('exact');
        expect(seen()).toEqual([true, 40]);
    });

    it('takes a height a person sets as a floor where the row was sized to its content, and as exact where it was exact', () => {
        open(row('data-height="15" data-row-rule="auto"') + row('data-height="15" data-row-rule="exact"'));
        const set = (at: number, points: number | null): unknown[] => {
            editor.commands.setTextSelection(at);
            setRowHeight(editor, points);
            const { $from } = editor.state.selection;
            const { height, heightRule } = $from.node(2).attrs;
            return [height, heightRule];
        };
        expect(set(4, 45)).toEqual([45, null]);
        const second = 1 + (editor.state.doc.nodeAt(1)?.nodeSize ?? 0);
        expect(set(second + 3, 30)).toEqual([30, 'exact']);
        expect(heights()).toEqual([60, 40]);
        expect(set(second + 3, null)).toEqual([null, null]);
    });
});
