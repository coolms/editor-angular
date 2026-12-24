import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import type { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { CoolmsEditorComponent } from '../../editor.component';
import { EDITOR_MANIFEST_PROVIDER, type EditorToolbarNodeManifest } from '../../editor.types';
import { provideCoolmsEditor } from '../../providers/provide-coolms-editor';

/** A selected picture has its own tools under the toolbar; nothing else does. */
describe("a picture's own tools", () => {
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

    const settle = async (): Promise<void> => {
        for (let i = 0; i < 4; i++) {
            await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
            fixture.detectChanges();
        }
    };
    const q = (t: string): HTMLInputElement | null => (fixture.nativeElement as HTMLElement).querySelector(`[data-test=${t}]`);

    it('shows width, height and alt text for a selected picture only; the width keeps the shape, and both are written back', async () => {
        fixture = TestBed.createComponent(CoolmsEditorComponent);
        document.body.appendChild(fixture.nativeElement as HTMLElement);
        fixture.componentRef.setInput('profile', 'document');
        fixture.componentRef.setInput('preserveDocumentFormatting', true);
        fixture.componentInstance.content.set('<p>Before</p><p><img src="data:image/png;base64,iVBORw0KGgo=" width="200" height="100"></p>');
        fixture.detectChanges();
        await settle();
        const editor = (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;
        expect(q('picture-tools')).toBeNull();
        let at = -1;
        editor.state.doc.descendants((n, pos) => { if (n.type.name === 'image') at = pos; });
        editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, at)));
        await settle();
        expect(q('picture-width')!.value).toBe('200');
        q('picture-width')!.value = '100';
        q('picture-width')!.dispatchEvent(new Event('change'));
        q('picture-alt')!.value = 'A chart of the year';
        q('picture-alt')!.dispatchEvent(new Event('change'));
        expect(editor.getHTML()).toMatch(/<img[^>]*width="100"[^>]*height="50"|<img[^>]*height="50"[^>]*width="100"/);
        expect(editor.getHTML()).toContain('alt="A chart of the year"');
        editor.commands.setTextSelection(2);
        await settle();
        expect(q('picture-tools')).toBeNull();
    });

    it('keeps the link on a picture, given back as it came and after a new width', async () => {
        const LINK: EditorToolbarNodeManifest = { ...BOLD, id: 'insert:link', label: 'Link', actionParams: { mark: 'link' }, extensions: ['link'] };
        TestBed.overrideProvider(EDITOR_MANIFEST_PROVIDER, {
            useValue: { getProfile: () => ({ contributors: [BOLD, LINK], allowedWidgets: [] }) },
        });
        fixture = TestBed.createComponent(CoolmsEditorComponent);
        document.body.appendChild(fixture.nativeElement as HTMLElement);
        fixture.componentRef.setInput('profile', 'document');
        fixture.componentRef.setInput('preserveDocumentFormatting', true);
        fixture.componentInstance.content.set('<p><a href="https://example.test/logo"><img src="data:image/png;base64,iVBORw0KGgo=" width="200" height="100"></a> after</p>'
            + '<p><a href="https://example.test/words">words<img src="data:image/png;base64,iVBORw0KGgo=" width="20" height="10"></a></p>');
        fixture.detectChanges();
        await settle();
        const editor = (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;
        const linked = (): string[] => {
            const page = new DOMParser().parseFromString(editor.getHTML(), 'text/html');
            return [...page.querySelectorAll('img')].map(picture => `${picture.closest('a')?.getAttribute('href')} ${picture.closest('a')?.textContent} ${picture.getAttribute('width')}`);
        };
        expect(linked()).toEqual(['https://example.test/logo  200', 'https://example.test/words words 20']);

        let at = -1;
        editor.state.doc.descendants((n, pos) => { if (n.type.name === 'image' && at < 0) at = pos; });
        editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, at)));
        await settle();
        q('picture-width')!.value = '100';
        q('picture-width')!.dispatchEvent(new Event('change'));

        expect(linked()).toEqual(['https://example.test/logo  100', 'https://example.test/words words 20']);
    });
});
