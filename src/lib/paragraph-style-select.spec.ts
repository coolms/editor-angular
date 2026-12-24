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
    /** An editor loads what its tools ask for: this one brings lists and headings. */
    const LIST: EditorToolbarNodeManifest = {
        ...BOLD, id: 'block:list', label: 'List', actionType: 'tiptap.toggleList', actionParams: { list: 'bulletList' },
        extensions: ['bulletList', 'listItem', 'heading'],
    };
    let fixture: ComponentFixture<CoolmsEditorComponent>;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(), provideHttpClientTesting(), provideCoolmsEditor(),
                { provide: EDITOR_MANIFEST_PROVIDER, useValue: { getProfile: () => ({ contributors: [BOLD, LIST], allowedWidgets: [] }) } },
            ],
        });
    });
    afterEach(() => fixture.nativeElement.remove());

    async function mount(
        styles: ReadonlyArray<{ id: string; name: string; default?: boolean }>,
        defaults: { fontFamily: string; fontSizePt: number } | null = null,
    ): Promise<HTMLSelectElement | null> {
        fixture = TestBed.createComponent(CoolmsEditorComponent);
        document.body.appendChild(fixture.nativeElement as HTMLElement);
        fixture.componentRef.setInput('profile', 'document');
        fixture.componentRef.setInput('pageGeometry', { width: '210mm', height: '297mm' });
        fixture.componentRef.setInput('preserveDocumentFormatting', true);
        fixture.componentRef.setInput('paragraphStyles', styles);
        fixture.componentRef.setInput('documentDefaults', defaults);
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

    it('draws a paragraph and an item where their file shows them, and saves the list an item is in and nothing shown', async () => {
        await mount([]);
        editor().commands.setContent('<h1 data-shown-indent="left:200" data-shown-spacing="before:240 after:0">h</h1>'
            + '<ul><li data-list="3" data-shown-indent="left:1440 hanging:360">a</li></ul><p data-list-off="" data-shown-indent="left:720">p</p>');
        const drawn = (selector: string): string => (editor().view.dom.querySelector(selector) as HTMLElement).style.marginLeft;
        expect([drawn('h1'), drawn(':scope > p')]).toEqual(['10pt', '36pt']);
        expect(drawn('li')).toContain('72pt');
        expect(editor().getHTML()).toBe('<h1>h</h1><ul><li><p data-list="3">a</p></li></ul><p data-list-off="">p</p>');
        editor().commands.setContent('<ul><ul><li data-list="3">deep</li></ul></ul>');
        expect(editor().getHTML(), 'an item with none above it').toBe('<ul><ul><li><p data-list="3">deep</p></li></ul></ul>');
    });

    it('stands an item read from right to left as far in at each level as its file says, with no space of the browser\'s own', async () => {
        await mount([]);
        const item = (text: string, right: number, inner = ''): string =>
            `<ul><li dir="rtl" data-shown-indent="right:${right} hanging:360">${text}${inner}</li></ul>`;
        editor().commands.setContent(`<p>edge</p>${item('a', 720, item('b', 1440, item('c', 2160)))}`);
        const [edge, a, b, c] = [...editor().view.dom.querySelectorAll('p')].map(p => p.getBoundingClientRect().right);
        expect(edge - a, 'the subject: the first level stands in').toBeGreaterThan(5);
        expect([(edge - b) / (edge - a), (edge - c) / (edge - a)].map(times => Math.round(times * 10) / 10)).toEqual([2, 3]);
    });

    it('draws no style list for a file that names none', async () => {
        expect(await mount([])).toBeNull();
    });

    it("shows a paragraph with no style of its own in the file's default style, and the document's own font and size", async () => {
        const select = await mount(
            // The default style stands second, so a select that merely falls to its first entry cannot pass.
            [{ id: 'BodyText', name: 'Body Text' }, { id: 'Normal', name: 'Normal', default: true }],
            { fontFamily: 'Calibri', fontSizePt: 11 },
        );
        const host = fixture.nativeElement as HTMLElement;
        // The second paragraph states no style: it is in Normal, as Word shows it.
        editor().commands.setTextSelection(7);
        fixture.detectChanges();

        expect(select!.selectedOptions[0].textContent!.trim()).toBe('Normal');
        expect([...select!.options].map(option => option.textContent!.trim())).not.toContain('No style of its own');
        const font = host.querySelector<HTMLSelectElement>('select[aria-label="Font family"]')!;
        expect(font.selectedOptions[0]?.textContent?.trim()).toBe('Calibri');
        expect([...font.options].map(option => option.textContent!.trim())).not.toContain('Default');
        expect(host.querySelector<HTMLInputElement>('input[aria-label="Font size in points"]')!.value).toBe('11');
    });

    it('keeps the "none" entries for a host that states no document defaults', async () => {
        const select = await mount([{ id: 'BodyText', name: 'Body Text' }]);
        const host = fixture.nativeElement as HTMLElement;
        editor().commands.setTextSelection(7);
        fixture.detectChanges();

        expect(select!.selectedOptions[0].textContent!.trim()).toBe('No style of its own');
        const font = host.querySelector<HTMLSelectElement>('select[aria-label="Font family"]')!;
        expect([...font.options].map(option => option.textContent!.trim())).toContain('Default');
    });
});
