import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import type { Editor } from '@tiptap/core';
import { CoolmsEditorComponent } from '../../editor.component';
import { type PageGeometry } from '../../editor.component';
import { EDITOR_MANIFEST_PROVIDER, type EditorToolbarNodeManifest } from '../../editor.types';
import { provideCoolmsEditor } from '../../providers/provide-coolms-editor';
import { drawnHeightPx } from './table-float';
import { tableFloatPageKey } from './table-float-plugin';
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
            id: 'block:table', group: 'block', priority: 60, icon: 'table', label: 'Table', actionType: 'table.insert',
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

        async function mountWith(doc: string, preserve = false, readOnly = false): Promise<HTMLElement[]> {
            fixture?.nativeElement.remove();
            fixture = TestBed.createComponent(CoolmsEditorComponent);
            document.body.appendChild(fixture.nativeElement as HTMLElement);
            fixture.componentRef.setInput('profile', 'document');
            fixture.componentRef.setInput('preserveDocumentFormatting', preserve);
            fixture.componentRef.setInput('readOnly', readOnly);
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

        it('draws the lines of a table from a file outside the room its cells give the text and the height its rows state, as Word does', async () => {
            const table = (eighths: number): string => `<table data-border-eighths="${eighths}"><tbody>`
                + '<tr data-height="36"><td colwidth="150" data-lines="L"><p>a</p></td><td colwidth="150" data-lines="L"><p>b</p></td></tr>'.repeat(3)
                    .replaceAll('L', ['top', 'right', 'bottom', 'left'].map((side) => eighths === 0 ? `${side}:0` : `${side}:${eighths}:000000:single`).join(' '))
                + '</tbody></table>';
            const scale = (): number => cells()[0].getBoundingClientRect().width / cells()[0].offsetWidth;
            const steps = (): number[] => {
                const tops = [...(fixture.nativeElement as HTMLElement).querySelectorAll('tr')].map((row) => row.getBoundingClientRect().top / scale());
                return tops.slice(1).map((y, i) => y - tops[i]);
            };
            for (const eighths of [4, 12]) {
                const [cell] = await mountWith(table(eighths));
                const line = Math.max(1, eighths / 6);
                // 5.4 pt is 7.2px: half the line that is drawn comes off it, so the text has the cell's width less two margins.
                expect(Number.parseFloat(getComputedStyle(cell).paddingLeft), `${eighths} at the left`).toBeCloseTo(7.2 - line / 2, 1);
                expect(Number.parseFloat(getComputedStyle(cell).paddingRight), `${eighths} at the right`).toBeCloseTo(7.2 - line / 2, 1);
                // 36 pt is 48px, more than its text needs, and the line on top of it.
                for (const step of steps()) expect(Math.abs(step - 48 - eighths / 6), `${eighths} from row to row: ${step}`).toBeLessThan(0.35);
                expect((fixture.componentInstance as unknown as { tiptap: Editor }).tiptap.getHTML()).toContain('data-height="36"');
            }
            // The same table without a line: nothing is added and nothing is taken.
            const [bare] = await mountWith(table(0).replace('data-border-eighths="0"', 'data-width-twips="4500"'));
            expect(getComputedStyle(bare).paddingLeft).toBe('7.2px');
            for (const step of steps()) expect(Math.abs(step - 48), `no line: ${step}`).toBeLessThan(0.35);
        });

        it('makes a row as tall as its text and the lines its file states, not the wider ones on the screen', async () => {
            const p = (text: string, after = 0): string => `<p data-shown-spacing="before:0 after:${after} line:240:auto">${text}</p>`;
            const table = (eighths: number, after = 0): string => `<table data-border-eighths="${eighths}"><tbody>`
                + `<tr><td>${p('a')}${p('b', after)}</td><td>${p('c')}</td></tr>`.repeat(4)
                + '</tbody></table>';
            const steps = (): number[] => {
                const scale = cells()[0].getBoundingClientRect().width / cells()[0].offsetWidth;
                const tops = [...(fixture.nativeElement as HTMLElement).querySelectorAll('tr')].map((row) => row.getBoundingClientRect().top / scale);
                return tops.slice(1).map((y, i) => y - tops[i]);
            };
            const text = (): number => {
                const scale = cells()[0].getBoundingClientRect().width / cells()[0].offsetWidth;
                return [...cells()[0].querySelectorAll('p')].reduce((sum, p) => sum + p.getBoundingClientRect().height / scale, 0);
            };
            // Half a point is two thirds of a pixel; three points are four, drawn as they are.
            for (const [eighths, after, wanted] of [[4, 0, 2 / 3], [24, 0, 4], [4, 120, 2 / 3 + 8]]) {
                await mountWith(table(eighths, after));
                for (const step of steps()) expect(Math.abs(step - text() - wanted), `${eighths}, ${after}: ${step} for ${text()}`).toBeLessThan(0.2);
                expect((fixture.componentInstance as unknown as { tiptap: Editor }).tiptap.getHTML(), 'nothing of it is saved').not.toContain('margin-bottom');
            }
        });

        it('gives a table from a file the same rows and the same room for text on every screen', async () => {
            const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
            const lines = ['top', 'right', 'bottom', 'left'].map((side) => `${side}:4:000000:single`).join(' ');
            const p = '<p data-shown-spacing="before:0 after:0 line:240:auto">';
            await mountWith('<table data-border-eighths="4"><tbody>'
                + `<tr><td colwidth="150" data-lines="${lines}">${p}a</p></td><td colwidth="150" data-lines="${lines}">${p}b</p></td></tr>`.repeat(5)
                + `<tr data-height="36"><td data-lines="${lines}">${p}a</p></td><td data-lines="${lines}">${p}b</p></td></tr>`.repeat(2)
                + '</tbody></table>');
            const page = host().querySelector<HTMLElement>('.ProseMirror')!;
            const seen: { zoom: number; drawn: number; step: number; stated: number; room: number }[] = [];
            for (const zoom of [1, 0.32, 1.31, 1.673, 2]) {
                // What a browser does by its own zoom, in place of the page's: a screen of another ratio, whose pixel is another part of a line.
                host().style.setProperty('--cms-screen-ratio', String(zoom));
                page.style.zoom = String(zoom);
                await settle();
                const tops = [...page.querySelectorAll('tr')].map((row) => row.getBoundingClientRect().top / zoom);
                const text = cells()[2].querySelector('p')!.getBoundingClientRect();
                seen.push({
                    zoom, drawn: Number.parseFloat(getComputedStyle(cells()[2]).borderTopWidth),
                    step: tops[2] - tops[1] - text.height / zoom, stated: tops[6] - tops[5], room: text.width / zoom,
                });
            }
            // The control: the line itself is not as wide at every zoom, or there would be nothing to give back.
            expect(Math.max(...seen.map((s) => s.drawn)) - Math.min(...seen.map((s) => s.drawn)), JSON.stringify(seen)).toBeGreaterThan(1);
            for (const { zoom, step, stated, room } of seen) {
                expect(Math.abs(step - 2 / 3), `${zoom}: over its text ${step}`).toBeLessThan(0.2);
                expect(Math.abs(stated - 48 - 2 / 3), `${zoom}: of a stated height ${stated}`).toBeLessThan(0.35);
                expect(Math.abs(room - seen[0].room), `${zoom}: room ${room} for ${seen[0].room}`).toBeLessThan(0.2);
            }
        });

        it('keeps the guide lines on a table from a file with no line at all, and a table written here as it was', async () => {
            const [bare] = await mountWith('<table data-border-eighths="0"><tbody><tr><td data-lines="top:0 right:0 bottom:0 left:0"><p>x</p></td></tr></tbody></table>');
            expect(getComputedStyle(bare).borderTopStyle).toBe('dashed');
            const [written] = await mountWith('<table><tbody><tr><td><p>x</p></td></tr></tbody></table>');
            expect([getComputedStyle(written).borderTopStyle, getComputedStyle(written).paddingTop]).toEqual(['dashed', '6px']);
        });

        it('lets the space at the end of a line hang over the edge of a page, as Word and the layout do', async () => {
            await mountWith('<p>Sliced butter 82,5%</p><p>End</p>');
            fixture.componentRef.setInput('pageGeometry', { width: '210mm', height: '297mm' });
            fixture.detectChanges();
            await settle();
            const editor = (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;
            const page = editor.view.dom;
            const at = (from: number, to: number): DOMRect => {
                const [a, b] = [editor.view.domAtPos(from), editor.view.domAtPos(to)];
                const range = document.createRange();
                range.setStart(a.node, a.offset);
                range.setEnd(b.node, b.offset);
                return range.getBoundingClientRect();
            };
            // Room for the first two words and a pixel, less than the space after them needs.
            const [words, space] = [at(1, 14).width, at(14, 15).width];
            expect(space, 'the subject: a space is wider than what is left').toBeGreaterThan(1.5);
            const narrow = document.createElement('style');
            narrow.textContent = `.ProseMirror p { width: ${words + 1}px }`;
            document.head.append(narrow);
            try {
                expect(at(8, 14).top, 'the second word beside the first').toBe(at(1, 7).top);
                expect(at(15, 20).top, 'the third below them').toBeGreaterThan(at(1, 7).top);
                page.style.whiteSpace = 'break-spaces';
                expect(at(8, 14).top, 'the control: where that space must fit, the second word goes down').toBeGreaterThan(at(1, 7).top);
                page.style.whiteSpace = '';

                // Many spaces after the last word: one line as before, all of them kept, and the caret on that line.
                const before = page.querySelectorAll('p')[1].getBoundingClientRect().height;
                const end = editor.state.doc.content.size - 1;
                editor.view.dispatch(editor.state.tr.insertText(' '.repeat(60), end));
                expect(page.querySelectorAll('p')[1].getBoundingClientRect().height).toBe(before);
                expect(editor.state.doc.lastChild!.textContent).toBe('End' + ' '.repeat(60));
                const caret = editor.view.coordsAtPos(editor.state.doc.content.size - 1);
                expect(caret.top - page.querySelectorAll('p')[1].getBoundingClientRect().top, 'the caret on the line').toBeLessThan(before);
                // One space typed after a full line: the caret stands past the edge by that space and no more, inside the margin of a cell.
                const edge = page.querySelector('p')!.getBoundingClientRect().right;
                expect(editor.view.coordsAtPos(15, -1).left - edge, 'the caret after one space').toBeLessThanOrEqual(space + 0.5);
            } finally {
                narrow.remove();
            }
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

        it('counts a floating table as high as it is now, not as high as the box the layout before gave it', async () => {
            const [cell] = await mountWith('<table data-float="h:margin xspec:right v:text y:0"><tbody><tr><td><p>x</p></td></tr></tbody></table><p>After</p>');
            const editor = (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;
            const table = cell.closest('table') as HTMLElement;
            const counted = (): number => drawnHeightPx(editor.view, 0) ?? 0;
            const heightPx = table.getBoundingClientRect().height;
            // As the layout says it where another table shares its room.
            editor.view.dispatch(editor.state.tr.setMeta(tableFloatPageKey, {
                widthPx: 794, marginLeftPx: 48, marginRightPx: 48, boxes: { 0: { belowPx: -6, fromParagraph: false, heightPx } },
            }));
            expect(Number.parseFloat((table.parentElement as HTMLElement).style.height), 'the subject: its box has a height').toBeCloseTo(heightPx, 1);
            expect(counted()).toBeCloseTo(heightPx, 1);

            editor.chain().setTextSelection(4).addRowAfter().run();
            expect(table.getBoundingClientRect().height, 'it has grown').toBeGreaterThan(heightPx + 10);
            expect(counted()).toBeCloseTo(table.getBoundingClientRect().height, 1);
            editor.chain().setTextSelection(4).deleteRow().run();
            expect(counted(), 'and is as high as before without the row').toBeCloseTo(heightPx, 1);
        });

        it('holds a table beside a floating one below those on its other side, where the layout has it', async () => {
            const table = (float: string, widthPx: number, points: number): string => `<table data-cell-margin-twips="0"${float}><tbody>`
                + `<tr data-height="${points}"><td colwidth="${widthPx}"><p>x</p></td></tr></tbody></table>`;
            // 180px high at the left. The table of the text comes below it, and beside one at the right.
            const above = table(' data-float="h:margin xspec:left v:text y:0"', 300, 135);
            const beside = table(' data-float="h:margin xspec:right v:text y:0"', 300, 75);
            const own = table('', 310, 75);
            for (const [order, doc, downPx] of [
                ['its neighbour after it', `${above}<p>x</p>${own}${beside}<p>y</p>`, -100],
                ['its neighbour before it', `${above}<p>x</p>${beside}${own}<p>y</p>`, 160],
            ] as const) {
                await mountWith(doc);
                const host = fixture.nativeElement as HTMLElement;
                host.classList.add('cms-editor--paged');
                for (const [name, value] of [['page-width', '794px'], ['page-margin-left', '48px'], ['page-margin-right', '48px']]) {
                    host.style.setProperty(`--cms-${name}`, value);
                }
                const { view } = (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;
                const at: number[] = [];
                view.state.doc.forEach((node, offset) => { if (node.type.name === 'table') at.push(offset); });
                const [text, next] = order === 'its neighbour after it' ? [at[1], at[2]] : [at[2], at[1]];
                const box = (offset: number): HTMLElement => view.nodeDOM(offset) as HTMLElement;
                const drawn = (offset: number): DOMRect => (box(offset).querySelector('table') ?? box(offset)).getBoundingClientRect();
                const draw = (side: 'left' | 'right' | 'both'): void => view.dispatch(view.state.tr.setMeta(tableFloatPageKey, {
                    widthPx: 794, marginLeftPx: 48, marginRightPx: 48, downPx: { [next]: downPx }, beside: { [text]: side },
                }));

                draw('right');
                const foot = drawn(at[0]).bottom;
                expect(Math.abs(drawn(text).top - foot), `${order}: at the foot of the one above it`).toBeLessThan(3);
                expect(Math.abs(drawn(text).left - drawn(at[0]).left), `${order}: at the left edge`).toBeLessThan(3);
                draw('left');
                expect(getComputedStyle(box(text)).clear).toBe('right');
                draw('both');
                expect(getComputedStyle(box(text)).clear).toBe('none');
                if (order === 'its neighbour after it') expect(drawn(text).top, 'the subject: held by nothing it goes up beside it').toBeLessThan(foot - 50);
            }
        });

        it('draws a table in a box of its own also where the document is only read: there too its box can be lower than it is', async () => {
            for (const readOnly of [false, true]) {
                const [cell] = await mountWith(DOC, false, readOnly);
                expect(cell.closest('table')?.parentElement?.className, String(readOnly)).toBe('tableWrapper');
            }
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
            expect(ids(rows, 'tr'), 'which looks like the one it is made from').toEqual([A, A]);
            await mountWith(inside);
            expect(ids((fixture.componentInstance as unknown as { tiptap: Editor }).tiptap, 'tr|th|td'), 'on a page').toEqual([null, null, null]);
        });

        /** The button, then the last cell of a grid of this size, as a person puts a table in; `at` puts the caret somewhere first. */
        async function putIn(rows: number, columns: number, ofAFile: boolean, doc = '<p>Before</p>', page: PageGeometry | null = null, at: (editor: Editor) => void = () => undefined): Promise<Editor> {
            await mountWith(doc, ofAFile);
            fixture.componentRef.setInput('pageGeometry', page);
            await settle();
            at((fixture.componentInstance as unknown as { tiptap: Editor }).tiptap);
            const root = fixture.nativeElement as HTMLElement;
            // On a page the tools stand on tabs, and this one is on Insert.
            root.querySelector<HTMLElement>('[data-tab="insert"]')?.click();
            await settle();
            const button = [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => (b.getAttribute('aria-label') ?? b.title) === 'Table');
            expect(button, 'the button').toBeDefined();
            button!.click();
            await settle();
            const cell = document.querySelector<HTMLElement>(`.gp-row:nth-child(${rows}) .gp-cell:nth-child(${columns})`);
            expect(cell, 'the grid').not.toBeNull();
            for (const type of ['mouseenter', 'mousedown', 'mouseup', 'click']) cell!.dispatchEvent(new MouseEvent(type, { bubbles: type !== 'mouseenter', button: 0 }));
            await settle();
            return (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;
        }

        it('draws a new table of a Word file with the lines it is saved with, and without a head row', async () => {
            const editor = await putIn(2, 3, true);
            expect(cells(), 'cells, none of them a head').toHaveLength(6);
            expect(fixture.nativeElement.querySelector('th')).toBeNull();
            for (const cell of cells()) {
                const look = getComputedStyle(cell);
                expect([look.borderTopStyle, look.borderLeftStyle, look.borderTopColor, look.paddingTop, look.paddingLeft]).toEqual(['solid', 'solid', 'rgb(0, 0, 0)', '0px', expect.stringMatching(/^[67](\.\d+)?px$/)]);
            }
            const saved = editor.getHTML();
            for (const fact of ['data-border-eighths="4"', 'data-border-color=""', 'data-cell-margin-twips="0"', 'data-cell-margin-horizontal-twips="108"']) expect(saved).toContain(fact);
            editor.commands.undo();
            expect(editor.getHTML(), 'one step back takes it all away').toBe('<p>Before</p>');
        });

        /** The widths the cells of each table state, a list for each row. */
        const widthsOf = (editor: Editor): number[][][] => {
            const tables: number[][][] = [];
            editor.state.doc.descendants((node) => {
                if (node.type.name === 'table') tables.push(node.children.map((row) => row.children.flatMap((cell) => (cell.attrs['colwidth'] as number[] | null) ?? [0])));
            });
            return tables;
        };
        const sum = (row: readonly number[]): number => row.reduce((all, one) => all + one, 0);

        it('makes a new table as wide as the text of its paper, whichever paper that is', async () => {
            for (const [width, height, side, text] of [['210mm', '297mm', '25.4mm', 601], ['297mm', '210mm', '25.4mm', 930], ['148mm', '210mm', '25.4mm', 367], ['210mm', '297mm', '50.8mm', 409]] as const) {
                const [table] = widthsOf(await putIn(2, 4, true, '<p>Before</p>', { width, height, margins: { top: '25.4mm', right: side, bottom: '25.4mm', left: side } }));
                expect(table, `${width}, margins ${side}`).toHaveLength(2);
                for (const row of table) {
                    expect(sum(row), `${width}, margins ${side}`).toBe(text);
                    expect(Math.max(...row) - Math.min(...row), 'its columns are alike').toBeLessThanOrEqual(1);
                }
            }
        });

        it('puts a table into a cell as wide as the cell inside its margins, and leaves the one around it alone', async () => {
            const outer = '<table data-border-eighths="8" data-border-color="FF0000" data-cell-margin-horizontal-twips="150"><tbody><tr>'
                + '<td colwidth="300"><p>left</p></td><td colwidth="200"><p>right</p></td></tr></tbody></table>';
            const page = { width: '210mm', height: '297mm' };
            const inCell = (editor: Editor): void => { editor.commands.setTextSelection(editor.state.doc.resolve(4).pos); };
            const [around, inner] = widthsOf(await putIn(1, 3, true, outer, page, inCell));
            expect(around).toEqual([[300, 200]]);
            expect(sum(inner[0]), '300 without ten pixels on either side').toBe(280);
            expect(cells()[0].closest('table')?.outerHTML).toContain('data-border-color="FF0000"');

            // Several cells selected: it stands in the first of them, and the table around it still has its own lines.
            const several = await putIn(1, 2, true, outer, page, (editor) => {
                const at: number[] = [];
                editor.state.doc.descendants((node, pos) => { if (node.type.name === 'tableCell') at.push(pos); });
                editor.commands.setCellSelection({ anchorCell: at[0], headCell: at[1] });
            });
            const tables: Record<string, unknown>[] = [];
            several.state.doc.descendants((node) => { if (node.type.name === 'table') tables.push(node.attrs); });
            expect(tables.map((one) => [one['borderEighths'], one['borderColor']])).toEqual([[8, 'FF0000'], [4, '']]);
            expect(widthsOf(several)[0]).toEqual([[300, 200]]);
        });

        it('gives a new table of a page its head row and the look of the page, as before', async () => {
            const editor = await putIn(2, 3, false);
            expect(fixture.nativeElement.querySelectorAll('th')).toHaveLength(3);
            expect(editor.getHTML()).not.toMatch(/data-border|data-cell-margin|colwidth/);
        });

        it('never writes them back', async () => {
            await mount(true);
            const editor = (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;
            expect(editor.getHTML()).toContain('Stated');
            expect(editor.getHTML()).not.toMatch(/data-lines|style="[^"]*border/);
        });
    });
});
