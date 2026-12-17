import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import type { Editor } from '@tiptap/core';
import { CoolmsEditorComponent } from '../../editor.component';
import { EDITOR_MANIFEST_PROVIDER, type EditorToolbarNodeManifest } from '../../editor.types';
import { provideCoolmsEditor } from '../../providers/provide-coolms-editor';
import { cellLinesStyle } from './table-lines';

describe("a table cell's own lines", () => {
    it('are drawn side by side as stated; a side without a line gives way to its neighbour', () => {
        expect(cellLinesStyle('top:4:FF0000:single right:0 bottom:12:auto:double left:8:00ff00:dashed')).toBe(
            'border-top: max(1px, 0.5pt) solid #FF0000; border-right: none; border-bottom: max(1px, 1.5pt) double #000; border-left: max(1px, 1pt) dashed #00ff00',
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

        it('shows them while the document is read, and the guide lines where none are stated', async () => {
            const [stated, plain] = await mount(true);
            expect(top(stated)).toBe('solid rgb(0, 0, 255)');
            expect(getComputedStyle(stated).borderBottomStyle).toBe('none');
            expect(getComputedStyle(plain).borderTopStyle).toBe('dashed');
        });

        it('keeps the guide lines while it is edited, and follows a switch of the mode', async () => {
            const [stated] = await mount(false);
            expect(getComputedStyle(stated).borderTopStyle).toBe('dashed');
            fixture.componentRef.setInput('readOnly', true);
            fixture.detectChanges();
            await settle();
            expect(top(cells()[0])).toBe('solid rgb(0, 0, 255)');
        });

        it('never writes them back', async () => {
            await mount(true);
            const editor = (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;
            expect(editor.getHTML()).toContain('Stated');
            expect(editor.getHTML()).not.toMatch(/data-lines|style="[^"]*border/);
        });
    });
});
