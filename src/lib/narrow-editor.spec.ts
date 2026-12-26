import { vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { Component } from '@angular/core';
import { By } from '@angular/platform-browser';
import type { Editor } from '@tiptap/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { CoolmsEditorComponent } from './editor.component';
import { EDITOR_MANIFEST_PROVIDER, type EditorToolbarNodeManifest } from './editor.types';
import { provideCoolmsEditor } from './providers/provide-coolms-editor';
import { EditorActionRegistry } from './registry/editor-action-registry';

@Component({
    standalone: true,
    imports: [CoolmsEditorComponent],
    template: `<coolms-editor profile="document" [pageGeometry]="{ width: '210mm', height: '297mm' }" content="<p>One</p>">
        @if (true) { <span cmsEditorView><button type="button" id="owners">Side by side</button></span> }
    </coolms-editor>`,
})
class OwnerComponent {}

/** The document editor as wide as a phone: one row of tools with a menu, and two fingers that scale the sheet alone. */
describe('the document editor on a phone', () => {
    const node = (id: string, icon: string, actionType = 'tiptap.toggleMark'): EditorToolbarNodeManifest => ({
        id, group: id.split(':')[0], priority: 10, icon, label: id, actionType, actionParams: { mark: 'bold' }, extensions: ['bold'], stateKeys: [],
    });
    const NODES = [
        ...['bold', 'italic', 'underline', 'link', 'strike', 'superscript', 'subscript', 'alignLeft', 'alignCenter', 'alignRight'].map(n => node('format:' + n, 'bi-type-bold')),
        ...['h1', 'h2', 'h3', 'bulletList', 'orderedList', 'table', 'footnote'].map(n => node('block:' + n, 'bi-type-h1', n === 'table' ? 'table.insert' : undefined)),
    ];
    let frame: HTMLElement;

    beforeEach(() => {
        frame = document.createElement('div');
        frame.style.cssText = 'position:fixed;left:0;top:0;display:flex;flex-direction:column;height:640px';
        document.body.appendChild(frame);
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(), provideHttpClientTesting(), provideCoolmsEditor(),
                { provide: EDITOR_MANIFEST_PROVIDER, useValue: { getProfile: () => ({ contributors: NODES, allowedWidgets: [] }) } },
            ],
        });
    });
    afterEach(() => {
        frame.remove();
        document.querySelectorAll('.cdk-overlay-container').forEach(c => c.replaceChildren());
    });

    const settle = async (fixture: ComponentFixture<unknown>): Promise<void> => {
        for (let i = 0; i < 4; i++) {
            await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
            fixture.detectChanges();
        }
    };
    async function mount(width: number): Promise<ComponentFixture<CoolmsEditorComponent>> {
        frame.style.width = `${width}px`;
        const fixture = TestBed.createComponent(CoolmsEditorComponent);
        frame.appendChild(fixture.nativeElement as HTMLElement);
        fixture.componentRef.setInput('profile', 'document');
        fixture.componentRef.setInput('pageGeometry', { width: '210mm', height: '297mm' });
        fixture.componentInstance.content.set('<p>One</p><p>Two</p>');
        fixture.detectChanges();
        await settle(fixture);
        return fixture;
    }
    const within = (selector: string): HTMLElement[] => [...frame.querySelectorAll<HTMLElement>(selector)];
    const labels = (root: ParentNode): string[] => [...root.querySelectorAll('.cms-editor__btn')].map(b => b.getAttribute('aria-label') ?? b.getAttribute('title') ?? '');

    it('draws its owner\'s view control in the bottom bar, right before the zoom', async () => {
        frame.style.width = '1000px';
        const fixture = TestBed.createComponent(OwnerComponent);
        frame.appendChild(fixture.nativeElement as HTMLElement);
        fixture.detectChanges();
        await settle(fixture);
        const bar = within('.cms-editor__statusbar')[0];
        const button = bar.querySelector<HTMLElement>('#owners')!.getBoundingClientRect();
        const zoom = bar.querySelector<HTMLElement>('.cms-editor-statusbar__zoom')!.getBoundingClientRect();
        expect(button.right).toBeLessThanOrEqual(zoom.left);
        expect(zoom.left - button.right).toBeLessThan(20);
        expect(bar.getBoundingClientRect().right - zoom.right, 'the zoom stays at the end').toBeLessThan(20);
    });

    /** The tools a person sees in the row; one the row has no room for keeps its place out of sight. */
    const shown = (root: ParentNode): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('.cms-toolbar-row__entry:not([inert]) .cms-editor__btn')];
    const more = (): HTMLElement => within('.cms-editor__toolbar [data-test="cms-toolbar-row-more"]')[0];
    const menu = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-test="cms-toolbar-row-menu"]');

    it('draws one row inside the screen, and every other tool in the menu at its end', async () => {
        const fixture = await mount(360);
        const toolbar = within('.cms-editor__toolbar')[0];
        expect(toolbar.offsetHeight).toBeLessThan(56);
        for (const button of shown(toolbar)) {
            const box = button.getBoundingClientRect();
            expect(box.width, 'a finger hits it').toBeGreaterThanOrEqual(40);
            expect(box.right).toBeLessThanOrEqual(360);
        }
        const inRow = shown(toolbar).map(b => b.getAttribute('aria-label') ?? '');
        expect(inRow.slice(0, 5)).toEqual(['format:bold', 'format:italic', 'format:underline', 'Undo', 'Redo']);

        more().click();
        await settle(fixture);
        const panel = menu()!;
        expect([...inRow, ...labels(panel)].filter(l => l !== 'Clear font').sort()).toEqual([...NODES.map(n => n.id), 'Undo', 'Redo'].sort());
        expect(panel.querySelector('[aria-label="Font family"]')).not.toBeNull();
        expect(panel.querySelector('.cms-editor__btn')!.getBoundingClientRect().width).toBeGreaterThanOrEqual(40);
        const box = panel.getBoundingClientRect();
        expect(box.left >= 0 && box.right <= window.innerWidth, `${box.left} to ${box.right}`).toBe(true);

        panel.querySelector<HTMLElement>('.cms-editor__btn')!.click();
        await settle(fixture);
        expect(menu(), 'it stays for the next tool').not.toBeNull();
    });

    it('a tool that opens something of its own closes the menu and hangs from its button', async () => {
        const fixture = await mount(360);
        const anchors: unknown[] = [];
        vi.spyOn(TestBed.inject(EditorActionRegistry), 'dispatch').mockImplementation((_type, _params, ctx) => { anchors.push(ctx.anchor); return Promise.resolve(); });
        const press = async (label: string): Promise<void> => {
            menu()!.querySelector<HTMLElement>(`[aria-label="${label}"]`)!.click();
            await settle(fixture);
        };
        more().click();
        await settle(fixture);
        await press('format:strike');
        expect(menu()).not.toBeNull();
        await press('block:table');
        expect(menu()).toBeNull();
        expect(anchors).toEqual([more(), more()]);
        const bold = shown(within('.cms-editor__toolbar')[0])[0];
        bold.click();
        expect(anchors[2], 'in the row it hangs from itself').toBe(bold);
    });

    it('a wide editor has one row too, a document\'s tools as in Word', async () => {
        await mount(1100);
        const toolbar = within('.cms-editor__toolbar')[0];
        expect(toolbar.offsetHeight).toBeLessThan(56);
        expect(shown(toolbar).slice(0, 4).map(b => b.getAttribute('aria-label'))).toEqual(['Undo', 'Redo', 'format:bold', 'format:italic']);
        expect(new Set(labels(toolbar)).size).toBe(NODES.length + 3);
        expect(within('.cms-editor__toolbar .cms-toolbar-row__entry:not([inert]) [aria-label="Font family"]').length).toBe(1);
    });

    it('takes a step back and again from the row, and offers neither where there is none', async () => {
        const fixture = await mount(1100);
        const button = (way: string): HTMLButtonElement => within(`[data-test="cms-editor-${way}"]`)[0] as HTMLButtonElement;
        const editor = (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;
        expect([button('undo').disabled, button('redo').disabled]).toEqual([true, true]);
        editor.commands.insertContentAt(1, 'Zero ');
        await settle(fixture);
        expect([button('undo').disabled, button('redo').disabled]).toEqual([false, true]);
        button('undo').click();
        await settle(fixture);
        expect(editor.getText()).toContain('One');
        expect(editor.getText()).not.toContain('Zero');
        expect([button('undo').disabled, button('redo').disabled]).toEqual([true, false]);
        button('redo').click();
        await settle(fixture);
        expect(editor.getText()).toContain('Zero One');
    });

    it('zooms from the bottom bar: a step, a named zoom, and back to the fit', async () => {
        const fixture = await mount(1000);
        const list = (): HTMLSelectElement => within('[data-test="cms-editor-statusbar-zoom"]')[0] as HTMLSelectElement;
        const width = (): number => within('.ProseMirror')[0].getBoundingClientRect().width;
        const choose = async (value: string): Promise<void> => {
            list().value = value;
            list().dispatchEvent(new Event('change'));
            await settle(fixture);
        };
        expect(list().value).toBe('fit');
        const fitted = width();
        await choose('50');
        const half = width();
        expect(list().value).toBe('50');
        within('[data-test="cms-editor-statusbar-zoom-in"]')[0].click();
        await settle(fixture);
        expect(width() / half).toBeCloseTo(1.1, 2);
        expect(list().selectedOptions[0].textContent).toBe('55%');
        await choose('fit');
        expect(width()).toBeCloseTo(fitted, 0);
        expect(within('.cms-editor__pager-label')[0].textContent?.trim()).toBe('Page 1 of 1');
    });

    it('keeps the owner\'s view under the source, which has no pages and no zoom', async () => {
        frame.style.width = '1000px';
        const fixture = TestBed.createComponent(OwnerComponent);
        frame.appendChild(fixture.nativeElement as HTMLElement);
        fixture.detectChanges();
        await settle(fixture);
        const editor = fixture.debugElement.query(By.directive(CoolmsEditorComponent)).componentInstance as CoolmsEditorComponent;
        for (const source of [true, false]) {
            editor.sourceMode.set(source);
            await settle(fixture);
            expect(within('#owners').length, String(source)).toBe(1);
            expect(within('[data-test="cms-editor-statusbar"]').length, String(source)).toBe(source ? 0 : 1);
        }
    });

    it('two fingers scale the sheet, the point between them stays there, and the toolbar keeps its size', async () => {
        const fixture = await mount(360);
        const scroller = within('.cms-editor__scroll')[0];
        const toolbar = within('.cms-editor__toolbar')[0].getBoundingClientRect();
        const width = (): number => within('.cms-editor__sheets')[0]?.getBoundingClientRect().width ?? within('.ProseMirror')[0].getBoundingClientRect().width;
        const before = width();
        const top = scroller.getBoundingClientRect().top;
        const touch = (type: string, ...xs: number[]): boolean => {
            const touches = xs.map((clientX, identifier) => new Touch({ identifier, target: scroller, clientX, clientY: top + 200 }));
            return scroller.dispatchEvent(new TouchEvent(type, { touches, bubbles: true, cancelable: true }));
        };
        expect(getComputedStyle(scroller).touchAction).toBe('pan-x pan-y');
        expect(touch('touchstart', 180), 'one finger scrolls').toBe(true);
        expect(touch('touchstart', 130, 230), 'two are the editor\'s').toBe(false);
        touch('touchmove', 80, 280);
        expect(width() / before).toBeCloseTo(2, 1);
        expect(within('.cms-editor__mount')[0].style.transform).toContain('scale(2)');
        touch('touchend');
        await settle(fixture);
        expect(within('.cms-editor__mount')[0].style.transform).toBe('');
        expect(width() / before).toBeCloseTo(2, 1);
        expect(within('.cms-editor__toolbar')[0].getBoundingClientRect().height).toBe(toolbar.height);
        const field = within('[data-test="cms-editor-statusbar-zoom"]')[0] as HTMLSelectElement;
        expect(Number.parseFloat(field.selectedOptions[0].textContent!) / 100).toBeCloseTo(before * 2 / (210 / 25.4 * 96), 1);
    });
});

/**
 * The fit and the layout answer the editor's WIDTH only. A host that grows with its content changes height whenever a
 * layout or a floating table's correction redraws; answering that with another fit and another layout is the loop the
 * autozoom once ran.
 */
describe('the document editor answers a change of its width, never of its height', () => {
    let frame: HTMLElement;

    beforeEach(() => {
        frame = document.createElement('div');
        frame.style.cssText = 'position:fixed;left:0;top:0;display:flex;flex-direction:column;width:1000px;height:640px';
        document.body.appendChild(frame);
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(), provideHttpClientTesting(), provideCoolmsEditor(),
                { provide: EDITOR_MANIFEST_PROVIDER, useValue: { getProfile: () => ({ contributors: [], allowedWidgets: [] }) } },
            ],
        });
    });
    afterEach(() => frame.remove());

    const settle = async (fixture: ComponentFixture<unknown>): Promise<void> => {
        for (let i = 0; i < 4; i++) {
            await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
            fixture.detectChanges();
        }
    };

    it('fits the sheet again when its width changes, and not when only its height does', async () => {
        const fixture = TestBed.createComponent(CoolmsEditorComponent);
        const host = fixture.nativeElement as HTMLElement;
        frame.appendChild(host);
        fixture.componentRef.setInput('profile', 'document');
        fixture.componentRef.setInput('pageGeometry', { width: '210mm', height: '297mm' });
        fixture.componentInstance.content.set('<p>One</p>');
        fixture.detectChanges();
        await settle(fixture);
        const fits = vi.spyOn(fixture.componentInstance as unknown as { fitSheet(): void }, 'fitSheet');

        // Its height follows its content (the page), so it is changed on the host itself, as a redraw would change it.
        const tall = host.getBoundingClientRect().height;
        host.style.flex = 'none';
        host.style.height = `${tall + 200}px`;
        await settle(fixture);
        expect(host.getBoundingClientRect().height, 'the host did change height').toBeGreaterThan(tall);
        expect(fits).not.toHaveBeenCalled();

        frame.style.width = '800px';
        await settle(fixture);
        expect(fits).toHaveBeenCalled();
    });
});

/** A window closes as the key goes down; the rest of the press went on to the tool that had opened it, and opened it again. */
describe('a window of the toolbar that is closed with Enter', () => {
    const tool = (id: string, actionType: string, extension: string): EditorToolbarNodeManifest => ({
        id, group: 'insert', priority: 10, icon: 'bi-link', label: id, actionType, actionParams: {}, extensions: [extension], stateKeys: [],
    });
    const NODES = [tool('Link', 'editor.openLinkDialog', 'link'), tool('Embed', 'embed.insert', 'dtmplEmbed')];
    const windows = () => document.querySelectorAll('.cms-dialog').length;
    let fixture: ComponentFixture<CoolmsEditorComponent>;

    afterEach(() => {
        fixture.destroy();
        (fixture.nativeElement as HTMLElement).remove();
        document.querySelectorAll('.cdk-overlay-container').forEach(c => c.replaceChildren());
    });
    const settle = async (): Promise<void> => {
        for (let i = 0; i < 6; i++) {
            await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
            fixture.detectChanges();
        }
    };

    for (const [name, field, made] of [
        ['Link', '#link-url', 'href="https://example.test/a"'],
        ['Embed', '#embed-url', 'data-url="https://example.test/a"'],
        ['Embed', '#embed-title', 'data-title="A film"'],
    ]) {
        it(`${name}, Enter in ${field}: stays closed, and the text has what was entered once`, async () => {
            TestBed.configureTestingModule({
                providers: [
                    provideHttpClient(), provideHttpClientTesting(), provideCoolmsEditor(),
                    { provide: EDITOR_MANIFEST_PROVIDER, useValue: { getProfile: () => ({ contributors: NODES, allowedWidgets: [] }) } },
                ],
            });
            fixture = TestBed.createComponent(CoolmsEditorComponent);
            const host = fixture.nativeElement as HTMLElement;
            host.style.cssText = 'position:fixed;left:0;top:0;width:800px;height:500px';
            document.body.appendChild(host);
            fixture.componentRef.setInput('profile', 'document');
            fixture.componentInstance.content.set('<p>One two three</p>');
            fixture.detectChanges();
            await settle();

            await userEvent.click(host.querySelector(`button[aria-label="${name}"]`)!);
            await settle();
            expect(windows()).toBe(1);
            await userEvent.click(document.querySelector(field === '#link-url' ? field : '#embed-url')!);
            await userEvent.keyboard('https://example.test/a');
            if (field === '#embed-title') {
                await userEvent.click(document.querySelector(field)!);
                await userEvent.keyboard('A film');
            }
            await userEvent.keyboard('{Enter}');
            await settle();

            expect(windows()).toBe(0);
            const text = host.querySelector('.ProseMirror')!;
            expect(text.innerHTML.split(made).length - 1).toBe(1);
            expect(text.textContent).toContain('One two three');
        }, 20000);
    }
});
