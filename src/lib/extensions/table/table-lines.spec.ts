import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import type { Editor } from '@tiptap/core';
import { CoolmsEditorComponent } from '../../editor.component';
import { EDITOR_MANIFEST_PROVIDER, type EditorToolbarNodeManifest } from '../../editor.types';
import { provideCoolmsEditor } from '../../providers/provide-coolms-editor';
import { cellLinesStyle } from './table-lines';
import { paragraphSpacingStyle } from './table-from-file';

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
        expect(paragraphSpacingStyle('before:0 after:160 line:259:auto')).toBe('margin-top: 0pt; margin-bottom: 8pt; line-height: 1.079');
        expect(paragraphSpacingStyle('before:20 after:0 line:280:exact')).toBe('margin-top: 1pt; margin-bottom: 0pt; line-height: 14pt');
        expect(paragraphSpacingStyle('before:0 after:0 line:300:atLeast')).toBe('margin-top: 0pt; margin-bottom: 0pt; line-height: max(1.15em, 15pt)');
        for (const value of ['', 'before:1', 'before:0 after:0 line:240:url(x)', 'before:0;color:red after:0']) {
            expect(paragraphSpacingStyle(value), value).toBeNull();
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

        async function mountWith(doc: string, preserve = false): Promise<HTMLElement[]> {
            fixture?.nativeElement.remove();
            fixture = TestBed.createComponent(CoolmsEditorComponent);
            document.body.appendChild(fixture.nativeElement as HTMLElement);
            fixture.componentRef.setInput('profile', 'document');
            fixture.componentRef.setInput('preserveDocumentFormatting', preserve);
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
            expect(p.style.lineHeight).toBe('1.5');
            const editor = (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;
            expect(editor.getHTML()).not.toMatch(/data-shown-spacing|style="[^"]*(margin|padding|border)/);
        });

        it('carries the id its file has for a table through what is done to it and around it, in a document alone', async () => {
            const [A, B, C] = ['0a1b2c3d4e5f', 'ffffffffffff', '000000000000'];
            const table = (keep: string, inside: string): string => `<table${keep && ` data-keep="${keep}"`}><tbody><tr><td>${inside}</td></tr></tbody></table>`;
            const brought = `${table(A, '<p>one</p>')}<p>between</p>${table(B, `<p>two</p>${table(C, '<p>in it</p>')}`)}${table('', '<p>new</p>')}${table('../part', '<p>no id</p>')}`;
            const opened = async (preserve: boolean): Promise<Editor> => {
                await mountWith(brought, preserve);
                return (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;
            };
            const ids = (of: Editor, tags = 'table'): (string | null)[] =>
                Array.from(of.getHTML().matchAll(new RegExp(`<(?:${tags})(?=[ >])([^>]*)>`, 'g')), ([, said]) => /data-keep="([^"]*)"/.exec(said)?.[1] ?? null);
            expect(ids(await opened(false)), 'on a page').toEqual([null, null, null, null, null]);

            const editor = await opened(true);
            const all = [A, B, C, null, null];
            expect(ids(editor)).toEqual(all);
            const at = (words: string): number => {
                let found = -1;
                editor.state.doc.descendants((node, pos) => { if (node.text === words) found = pos; });
                expect(found, words).toBeGreaterThan(0);
                return found;
            };

            editor.chain().setTextSelection(at('two')).addRowAfter().addColumnAfter().run();
            expect(editor.getHTML().match(/<tr/g), 'the control: a row more').toHaveLength(6);
            expect(ids(editor), 'a row and a column more').toEqual(all);
            editor.chain().setTextSelection(at('one')).deleteTable().run();
            expect(ids(editor), 'the first one deleted').toEqual(all.slice(1));
            editor.commands.undo();
            expect(ids(editor), 'and brought back').toEqual(all);

            const { dom } = editor.view.serializeForClipboard(editor.state.doc.slice(0, editor.state.doc.firstChild?.nodeSize ?? 0));
            editor.commands.setTextSelection(at('between'));
            editor.view.pasteHTML(dom.innerHTML);
            expect(ids(editor), 'and copied').toEqual([A, ...all]);

            const inside = `<table><tbody><tr data-keep="${A}"><th data-keep="${B}"><p>head</p></th><td data-keep="${C}"><p>turned</p></td></tr></tbody></table>`;
            await mountWith(inside, true);
            const rows = (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;
            expect(ids(rows, 'tr|th|td'), 'a row and its cells').toEqual([A, B, C]);
            rows.commands.focus('end');
            rows.commands.addRowAfter();
            expect(ids(rows, 'tr|th|td').slice(0, 3), 'with a row behind it').toEqual([A, B, C]);
            expect(ids(rows, 'tr'), 'which is a new one').toEqual([A, null]);
            await mountWith(inside);
            expect(ids((fixture.componentInstance as unknown as { tiptap: Editor }).tiptap, 'tr|th|td'), 'on a page').toEqual([null, null, null]);
        });

        it('never writes them back', async () => {
            await mount(true);
            const editor = (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;
            expect(editor.getHTML()).toContain('Stated');
            expect(editor.getHTML()).not.toMatch(/data-lines|style="[^"]*border/);
        });
    });
});
