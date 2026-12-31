import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { SidePanelKeeper } from '@coolms/core-angular';
import type { SidePanelState } from '@coolms/ui-client';
import type { Editor } from '@tiptap/core';
import { CellSelection } from '@tiptap/pm/tables';
import { CoolmsEditorComponent } from './editor.component';
import { EDITOR_MANIFEST_PROVIDER, type EditorToolbarNodeManifest } from './editor.types';
import type { DocumentParagraphStyle } from './extensions/paragraph-format/style-look';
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
        extensions: ['bulletList', 'listItem', 'heading', 'table', 'tableRow', 'tableHeader', 'tableCell', 'history'],
    };
    /** The alignment button of a real profile. */
    const CENTRE: EditorToolbarNodeManifest = {
        ...BOLD, id: 'format:alignCenter', label: 'Centre', actionType: 'cmsTextAlign.set', actionParams: { align: 'center' },
        extensions: [], stateKeys: ['[align=center]'],
    };
    const LINES = ([['1', 240, 'Single'], ['15', 360, '1.5'], ['2', 480, 'Double']] as const).map(([id, line, label]): EditorToolbarNodeManifest => ({
        ...BOLD, id: `format:lineSpacing${id}`, label, actionType: 'paragraph.format', actionParams: { lineSpacing: line }, extensions: [],
    }));
    let fixture: ComponentFixture<CoolmsEditorComponent>;
    let panel: SidePanelState;

    beforeEach(() => {
        panel = { open: false, mode: 'tiles', width: 280 };
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(), provideHttpClientTesting(), provideCoolmsEditor(),
                { provide: EDITOR_MANIFEST_PROVIDER, useValue: { getProfile: () => ({ contributors: [BOLD, LIST, CENTRE, ...LINES], allowedWidgets: [] }) } },
                { provide: SidePanelKeeper, useValue: { read: () => panel, keep: (_editor: string, state: SidePanelState) => { panel = state; } } },
            ],
        });
    });
    afterEach(() => fixture.nativeElement.remove());

    async function mount(
        styles: readonly DocumentParagraphStyle[],
        defaults: { fontFamily: string; fontSizePt: number } | null = null,
        text = '<p data-style="BodyText">One</p><p>Two</p>',
    ): Promise<HTMLSelectElement | null> {
        fixture = TestBed.createComponent(CoolmsEditorComponent);
        document.body.appendChild(fixture.nativeElement as HTMLElement);
        fixture.componentRef.setInput('profile', 'document');
        fixture.componentRef.setInput('pageGeometry', { width: '210mm', height: '297mm' });
        fixture.componentRef.setInput('preserveDocumentFormatting', true);
        fixture.componentRef.setInput('paragraphStyles', styles);
        fixture.componentRef.setInput('documentDefaults', defaults);
        fixture.componentInstance.content.set(text);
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

    it('says the line spacing at the caret in one list, a spacing of the file\'s own too, and gives the one chosen', async () => {
        await mount([], null, '<p data-spacing="line:360:auto">a</p><p>b</p><p data-spacing="line:259:auto">c</p><p data-spacing="line:280:exact">d</p><p data-spacing="line:240:atLeast">e</p>');
        const list = (): HTMLSelectElement => (fixture.nativeElement as HTMLElement).querySelector('[data-test=cms-editor-line-spacing]')!;
        const says = (at: number): string => {
            editor().commands.setTextSelection(at);
            fixture.detectChanges();
            return list().selectedOptions[0].textContent!.trim();
        };
        expect([1, 4, 7, 10, 13].map(says)).toEqual(['1.5', 'Single', '1.08', '14 pt', 'At least 12 pt']);
        expect(list().options.length, 'what is not offered stands there too').toBe(4);
        says(7);
        list().value = 'format:lineSpacing2';
        list().dispatchEvent(new Event('change'));
        fixture.detectChanges();
        expect([list().selectedOptions[0].textContent!.trim(), list().options.length]).toEqual(['Double', 3]);
        expect(editor().getHTML()).toContain('<p data-spacing="line:480:auto">c</p>');
    });

    it('gives a line spacing to every selected cell and to no other', async () => {
        await mount([], null, '<table><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></table>');
        const cells: number[] = [];
        editor().state.doc.descendants((node, pos) => { if (node.type.name === 'tableCell') cells.push(pos); });
        editor().view.dispatch(editor().state.tr.setSelection(CellSelection.create(editor().state.doc, cells[0], cells[2])));
        editor().commands.setLineSpacing(480);
        const given = [...new DOMParser().parseFromString(editor().getHTML(), 'text/html').querySelectorAll('td p')].map((p) => [p.textContent, p.getAttribute('data-spacing')]);
        expect(given).toEqual([['a', 'line:480:auto'], ['b', null], ['c', 'line:480:auto'], ['d', null]]);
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

    describe('in the panel beside the page', () => {
        const letters = (over: object): Readonly<Record<string, unknown>> =>
            ({ fontFamily: { ascii: 'Arial' }, fontSize: 11, color: null, bold: false, italic: false, ...over });
        const STYLES: readonly DocumentParagraphStyle[] = [
            { id: 'Normal', name: 'Normal', default: true, inUse: true, inherited: letters({}), shownSpacing: 'before:0 after:160 line:259:auto' },
            { id: 'Title', name: 'Title', inUse: false, inherited: letters({ fontSize: 24, bold: true, color: '1F4E79' }),
                shownSpacing: 'before:240 after:120 line:240:auto', shownAlign: 'center' },
            { id: 'Block text', name: 'Block text', inUse: true, inherited: letters({ italic: true }), shownSpacing: 'before:0 after:0 line:240:auto', shownIndent: 'left:720' },
            { id: 'Bare', name: 'Bare', inUse: false },
        ];
        const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
        const q = (test: string): HTMLElement | null => host().querySelector(`[data-test="${test}"]`);
        const entry = (id: string): HTMLElement => host().querySelector<HTMLElement>(`[data-entry="${id}"]`)!;
        const line = (n: number): CSSStyleDeclaration => getComputedStyle(editor().view.dom.querySelectorAll('p, h1')[n]!);
        const pick = async (id: string): Promise<void> => { entry(id).click(); fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges(); };
        const opened = async (text?: string): Promise<void> => {
            panel = { ...panel, open: true };
            await mount(STYLES, null, text);
            editor().commands.setTextSelection(2);
            fixture.detectChanges();
        };

        it('is opened and closed by the button beside the style box, and is kept as it was left', async () => {
            await mount(STYLES);
            expect(q('cms-side-panel')).toBeNull();
            q('cms-editor-styles')!.click();
            fixture.detectChanges();
            expect([q('cms-side-panel')?.getAttribute('aria-label'), q('cms-editor-styles')!.getAttribute('aria-pressed'), panel.open]).toEqual(['Styles', 'true', true]);
            q('cms-editor-styles')!.click();
            fixture.detectChanges();
            expect([q('cms-side-panel'), panel.open]).toEqual([null, false]);
        });

        it('shows each style by a sample of it on paper, those the document uses first, and marks the one at the caret', async () => {
            await opened('<p data-style="Title">One</p><p>Two</p>');
            expect([...host().querySelectorAll('[data-entry]')].map(one => one.getAttribute('data-entry'))).toEqual(['Normal', 'Block text', 'Title', 'Bare']);
            const sample = getComputedStyle(entry('Title').querySelector('.cms-editor__sample')!);
            expect([sample.fontFamily, sample.fontWeight, sample.color, sample.fontSize]).toEqual(['Arial', '700', 'rgb(31, 78, 121)', '28px']);
            expect([entry('Title').title, entry('Bare').title]).toEqual(['Arial 24, bold, centred', 'Bare']);
            expect(host().querySelector('[aria-current=true]')?.getAttribute('data-entry')).toBe('Title');
        });

        it('gives the paragraph the whole look of the style at once, takes it back with one undo, and writes only its name', async () => {
            await opened('<p data-style="Normal" data-shown-spacing="before:0 after:160 line:259:auto">One</p><p>Two</p>');
            await pick('Title');
            const now = line(0);
            expect([now.fontSize, now.fontWeight, now.color, now.textAlign, now.marginTop, now.marginBottom])
                .toEqual(['32px', '700', 'rgb(31, 78, 121)', 'center', '16px', '8px']);
            expect(line(1).textAlign, 'the next paragraph is as it was').not.toBe('center');
            expect(editor().getHTML()).toContain('data-style="Title"');
            expect(editor().getHTML()).not.toMatch(/data-shown|text-align|margin/);

            await pick('Block text');
            expect([line(0).fontStyle, line(0).textAlign === 'center', line(0).marginLeft]).toEqual(['italic', false, '48px']);
            editor().commands.undo();
            editor().commands.undo();
            expect([line(0).fontWeight, line(0).marginBottom]).toEqual(['400', '10.6667px']);
        });

        it('takes a link along, which keeps what its own style says, and brings both back with one undo', async () => {
            const run = (over: object, text: string): string =>
                `<span data-character-style="Hyperlink" data-inherited='${JSON.stringify(letters(over))}'>${text}</span>`;
            const text = (over: object): string => `<p data-style="Normal" data-inherited='${JSON.stringify(letters({}))}'>One ${run(over, 'two')} ${run({ fontSize: 8 }, 'small')}</p><p>${run(over, 'other')}</p>`;
            await opened(text({ color: '0563C1' }));
            const looks = (): string[][] => [...editor().view.dom.querySelectorAll('[data-character-style]')]
                .map(one => getComputedStyle(one)).map(one => [one.fontSize, one.fontWeight, one.fontStyle, one.color]);
            const before = looks();
            expect(before[0], 'the subject').toEqual(['14.6667px', '400', 'normal', 'rgb(5, 99, 193)']);

            await pick('Title');
            expect(looks()).toEqual([
                ['32px', '700', 'normal', 'rgb(5, 99, 193)'],
                ['10.6667px', '700', 'normal', 'rgb(31, 78, 121)'],
                before[2],
            ]);
            await pick('Block text');
            expect(looks()[0]).toEqual(['14.6667px', '400', 'italic', 'rgb(5, 99, 193)']);
            expect(editor().getText()).toContain('One two small');

            editor().commands.undo();
            editor().commands.undo();
            expect(looks()).toEqual(before);
        });

        it('leaves what the paragraph states itself over the style', async () => {
            await opened('<p data-spacing="before:600" style="text-align: right">One</p><p>Two</p>');
            await pick('Title');
            expect([line(0).marginTop, line(0).marginBottom, line(0).textAlign]).toEqual(['40px', '8px', 'right']);
        });

        it('gives a paragraph of a table the letters, and leaves its spacing to the table', async () => {
            await opened('<table><tbody><tr><td><p data-shown-spacing="before:0 after:0 line:240:auto">One</p></td></tr></tbody></table><p>Two</p>');
            editor().commands.setTextSelection(5);
            expect(editor().state.selection.$from.parent.textContent, 'the subject').toBe('One');
            await pick('Title');
            expect(line(0).fontWeight).toBe('700');
            expect(editor().state.selection.$from.parent.attrs).toMatchObject({ paragraphStyle: 'Title', shownSpacing: null, shownAlign: 'center' });
        });

        it('knows a paragraph its style centres: its button is lit, and a press puts it to the side', async () => {
            await opened('<p data-style="Title" data-shown-align="center">One</p><ul><li data-shown-align="right">Two</li></ul>');
            const centre = host().querySelector<HTMLElement>('button[aria-label="Centre"]')!;
            expect([line(0).textAlign, line(1).textAlign, centre.classList.contains('cms-editor__btn--active')]).toEqual(['center', 'right', true]);
            expect(centre.getAttribute('aria-pressed'), 'said to a screen reader too').toBe('true');
            expect(host().querySelector('button[aria-label="Bold"]')?.hasAttribute('aria-pressed'), 'a tool that knows no state says none').toBe(false);
            centre.click();
            fixture.detectChanges();
            expect([line(0).textAlign, centre.classList.contains('cms-editor__btn--active'), centre.getAttribute('aria-pressed')]).toEqual(['left', false, 'false']);
            expect(editor().getHTML(), 'which the paragraph then states').toContain('text-align: left');
            centre.click();
            expect(line(0).textAlign).toBe('center');
        });

        it('makes the page fit the room it leaves', async () => {
            host().style.cssText = '';
            await mount(STYLES);
            Object.assign(host().style, { position: 'fixed', left: '0', top: '0', width: '1000px', height: '600px' });
            const zoom = (): number => Number(host().style.getPropertyValue('--cms-page-zoom'));
            const settled = async (): Promise<number> => {
                await new Promise(done => setTimeout(done, 120));
                fixture.detectChanges();
                return zoom();
            };
            const alone = await settled();
            q('cms-editor-styles')!.click();
            fixture.detectChanges();
            const beside = await settled();
            expect([beside < alone, beside > 0]).toEqual([true, true]);
            q('cms-editor-styles')!.click();
            fixture.detectChanges();
            expect(await settled()).toBe(alone);
        });
    });
});
