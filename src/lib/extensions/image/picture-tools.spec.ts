import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import type { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { CoolmsEditorComponent } from '../../editor.component';
import { EDITOR_MANIFEST_PROVIDER, type EditorToolbarNodeManifest } from '../../editor.types';
import { provideCoolmsEditor } from '../../providers/provide-coolms-editor';

/** A selected picture has its own tools: on a tab of their own over a page, under the toolbar where there are no tabs; nothing else does. */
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

    it('shows the size and the words of the picture that is selected now, also straight after another one', async () => {
        fixture = TestBed.createComponent(CoolmsEditorComponent);
        document.body.appendChild(fixture.nativeElement as HTMLElement);
        fixture.componentRef.setInput('profile', 'document');
        fixture.componentRef.setInput('preserveDocumentFormatting', true);
        const picture = (alt: string, width: number, height: number): string => `<p><img src="data:image/png;base64,iVBORw0KGgo=" alt="${alt}" width="${width}" height="${height}"></p>`;
        fixture.componentInstance.content.set(picture('A map', 200, 100) + picture('A chart', 90, 60));
        fixture.detectChanges();
        await settle();
        const editor = (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap, places: number[] = [], said: string[][] = [];
        editor.state.doc.descendants((node, pos) => { if (node.type.name === 'image') places.push(pos); });
        for (const at of places) {
            editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, at)));
            await settle();
            said.push(['picture-width', 'picture-height', 'picture-alt'].map((name) => q(name)!.value));
        }
        expect(said).toEqual([['200', '100', 'A map'], ['90', '60', 'A chart']]);
    });

    it('over a page they stand on a tab that comes with the picture, wait for a press, and stay for the next picture', async () => {
        fixture = TestBed.createComponent(CoolmsEditorComponent);
        const root = fixture.nativeElement as HTMLElement;
        document.body.appendChild(root);
        fixture.componentRef.setInput('profile', 'document');
        fixture.componentRef.setInput('preserveDocumentFormatting', true);
        fixture.componentRef.setInput('pageGeometry', { width: '210mm', height: '297mm' });
        const picture = (width: number, height: number): string => `<p><img src="data:image/png;base64,iVBORw0KGgo=" width="${width}" height="${height}"></p>`;
        fixture.componentInstance.content.set(`<p>Before</p>${picture(200, 100)}${picture(90, 60)}`);
        fixture.detectChanges();
        await settle();
        const editor = (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap, places: number[] = [];
        editor.state.doc.descendants((node, pos) => { if (node.type.name === 'image') places.push(pos); });
        const tabs = (): string[] => [...root.querySelectorAll<HTMLElement>('[role="tab"]')].map((tab) => tab.textContent!.trim() + (tab.getAttribute('aria-selected') === 'true' ? '*' : ''));
        const select = async (at: number): Promise<void> => {
            editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, at)));
            await settle();
        };
        expect(tabs()).toEqual(['Home*']);
        await select(places[0]);
        expect(tabs()).toEqual(['Home*', 'Picture']);
        expect(q('picture-width'), 'its tools wait for a press').toBeNull();
        root.querySelector<HTMLElement>('[data-tab="picture"]')!.click();
        await settle();
        expect([tabs(), q('picture-width')!.value]).toEqual([['Home', 'Picture*'], '200']);
        await select(places[1]);
        expect([tabs(), q('picture-width')!.value]).toEqual([['Home', 'Picture*'], '90']);
        editor.commands.setTextSelection(2);
        await settle();
        expect([tabs(), q('picture-width')]).toEqual([['Home*'], null]);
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

    it('offers a link for a selected picture too, and says how many pasted ones did not come in', async () => {
        const LINK: EditorToolbarNodeManifest = { ...BOLD, id: 'insert:link', label: 'Link', actionType: 'editor.openLinkDialog', actionParams: {}, extensions: ['link'] };
        TestBed.overrideProvider(EDITOR_MANIFEST_PROVIDER, { useValue: { getProfile: () => ({ contributors: [BOLD, LINK], allowedWidgets: [] }) } });
        fixture = TestBed.createComponent(CoolmsEditorComponent);
        document.body.appendChild(fixture.nativeElement as HTMLElement);
        fixture.componentRef.setInput('profile', 'document');
        fixture.componentRef.setInput('preserveDocumentFormatting', true);
        fixture.componentRef.setInput('pageGeometry', { width: '210mm', height: '297mm' });
        fixture.componentInstance.content.set('<p>Before</p><p><img src="data:image/png;base64,iVBORw0KGgo=" width="200" height="100"></p>');
        fixture.detectChanges();
        await settle();
        const editor = (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;
        const button = (name: string) => (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
        editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 9)));
        await settle();
        expect([button('Link').disabled, button('Bold').disabled]).toEqual([false, false]);
        editor.commands.setLink({ href: 'https://example.test/a' });
        expect(editor.getHTML()).toMatch(/<a [^>]*href="https:\/\/example\.test\/a"[^>]*><img /);
        editor.commands.setTextSelection(2);
        await settle();

        const said: number[] = [];
        fixture.componentInstance.picturesLeftOut.subscribe((count) => said.push(count));
        const paste = async (html: string): Promise<void> => {
            const clipboardData = new DataTransfer();
            clipboardData.setData('text/html', html);
            editor.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
            // Until the intake has nothing more to read, however long that takes on a busy machine.
            const intake = editor.state.plugins.find((one) => (one as unknown as { key: string }).key.startsWith('coolmsPictureIntake$'))!;
            await vi.waitFor(() => { expect(intake.getState(editor.state)).toEqual([]); }, { timeout: 10_000, interval: 10 });
        };
        await paste('<p>words <img src="https://example.test/a.png"></p>');
        expect(said).toEqual([1]);

        const canvas = document.createElement('canvas');
        canvas.width = 100;
        canvas.height = 4000;
        await paste(`<img src="${canvas.toDataURL('image/png')}">`);
        const heights: number[] = [];
        editor.state.doc.descendants((n) => { if (n.type.name === 'image') heights.push(n.attrs['height'] as number); });
        expect(Math.min(...heights.filter((one) => one !== 100)), 'the 257 mm between two margins of 20').toBeGreaterThan(725);
        expect(Math.max(...heights)).toBeLessThan(730);
    });
});
