import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import type { Editor } from '@tiptap/core';
import { CoolmsEditorComponent } from './editor.component';
import { EDITOR_MANIFEST_PROVIDER, type EditorToolbarNodeManifest } from './editor.types';
import { provideCoolmsEditor } from './providers/provide-coolms-editor';

/** The document editor offers the file's own paragraph styles before the font, and gives the paragraph the one chosen. */
describe("the document editor's paragraph styles", () => {
    const BOLD: EditorToolbarNodeManifest = {
        id: 'format:bold', group: 'format', priority: 10, icon: 'bi-type-bold', label: 'Bold', actionType: 'tiptap.toggleMark',
        actionParams: { mark: 'bold' }, extensions: ['bold'], stateKeys: [],
    };
    let fixture: ComponentFixture<CoolmsEditorComponent>;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(), provideHttpClientTesting(), provideCoolmsEditor(),
                { provide: EDITOR_MANIFEST_PROVIDER, useValue: { getProfile: () => ({ contributors: [BOLD], allowedWidgets: [] }) } },
            ],
        });
    });
    afterEach(() => fixture.nativeElement.remove());

    async function mount(styles: ReadonlyArray<{ id: string; name: string }>): Promise<HTMLSelectElement | null> {
        fixture = TestBed.createComponent(CoolmsEditorComponent);
        document.body.appendChild(fixture.nativeElement as HTMLElement);
        fixture.componentRef.setInput('profile', 'document');
        fixture.componentRef.setInput('pageGeometry', { width: '210mm', height: '297mm' });
        fixture.componentRef.setInput('preserveDocumentFormatting', true);
        fixture.componentRef.setInput('paragraphStyles', styles);
        fixture.componentInstance.content.set('<p data-style="BodyText">One</p><p>Two</p>');
        fixture.detectChanges();
        for (let i = 0; i < 4; i++) {
            await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
            fixture.detectChanges();
        }
        return (fixture.nativeElement as HTMLElement).querySelector('[data-test=cms-editor-paragraph-style]');
    }
    const editor = (): Editor => (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;

    it("names the cursor's style by its name, and the one chosen is the paragraph's, written back by its id", async () => {
        const select = await mount([{ id: 'BodyText', name: 'Body Text' }, { id: 'Quote', name: 'Quote' }]);
        expect(select).not.toBeNull();
        editor().commands.setTextSelection(2);
        fixture.detectChanges();
        expect(select!.selectedOptions[0].textContent!.trim()).toBe('Body Text');
        select!.value = 'Quote';
        select!.dispatchEvent(new Event('change'));
        expect(editor().getHTML()).toContain('<p data-style="Quote">One</p>');
    });

    it('draws no style list for a file that names none', async () => {
        expect(await mount([])).toBeNull();
    });
});
