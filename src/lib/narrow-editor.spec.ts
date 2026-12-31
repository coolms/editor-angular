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
    async function mount(width: number, html = '<p>One</p><p>Two</p>'): Promise<ComponentFixture<CoolmsEditorComponent>> {
        frame.style.width = `${width}px`;
        const fixture = TestBed.createComponent(CoolmsEditorComponent);
        frame.appendChild(fixture.nativeElement as HTMLElement);
        fixture.componentRef.setInput('profile', 'document');
        fixture.componentRef.setInput('pageGeometry', { width: '210mm', height: '297mm' });
        fixture.componentInstance.content.set(html);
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
    const tools = (): HTMLElement => within('.cms-toolbar-tabs__tools')[0];
    const tabs = (): string[] => within('[role="tab"]').map(t => t.textContent!.trim());
    const choose = async (fixture: ComponentFixture<unknown>, name: string): Promise<void> => { within(`[data-tab="${name}"]`)[0].click(); await settle(fixture); };
    const more = (): HTMLElement => within('.cms-toolbar-tabs__tools [data-test="cms-toolbar-row-more"]')[0];
    const menu = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-test="cms-toolbar-row-menu"]');

    it('has its tabs as a switch at the bottom, and one row of tools a finger draws sideways', async () => {
        const fixture = await mount(360);
        expect(tabs()).toEqual(['Home', 'Insert']);
        const [names, bar] = [within('.cms-toolbar-tabs__names')[0], within('.cms-editor__statusbar')[0]].map(e => e.getBoundingClientRect());
        expect(names.top, 'under everything').toBeGreaterThanOrEqual(bar.bottom - 1);
        expect(names.height).toBeGreaterThanOrEqual(40);
        const seen = new Set<string>();
        for (const name of ['home', 'insert']) {
            await choose(fixture, name);
            expect(tools().offsetHeight, name).toBeLessThan(56);
            const row = tools().querySelector<HTMLElement>('.cms-toolbar-row')!;
            expect(shown(tools()).length, 'none behind a menu').toBe(tools().querySelectorAll('.cms-editor__btn').length);
            for (const button of shown(tools())) {
                expect(button.getBoundingClientRect().width, 'a finger hits it').toBeGreaterThanOrEqual(40);
                seen.add(button.getAttribute('aria-label') ?? button.title);
            }
            if (name === 'home') {
                row.scrollLeft = 10_000;
                const last = shown(tools()).at(-1)!.getBoundingClientRect();
                expect(row.scrollLeft).toBeGreaterThan(0);
                expect(last.right, 'the last one can be drawn into sight').toBeLessThanOrEqual(361);
            }
        }
        expect([...seen].sort()).toEqual([...NODES.map(n => n.id), 'Undo', 'Redo', 'Clear font'].sort());
    });

    it('hides the tools and shows them again, and the page stays where it is', async () => {
        // More lines than the pane has room for: the desk has something to scroll.
        const fixture = await mount(1100, '<p>One</p>'.repeat(60));
        // The styles name the element `coolms-editor`; the host of a test is a div, and without them its desk is as high as the page and never scrolls.
        (fixture.nativeElement as HTMLElement).style.cssText = 'display: flex; flex-direction: column; flex: 1; min-height: 0';
        await settle(fixture);
        const editor = (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;
        editor.commands.focus(1, { scrollIntoView: false });
        await settle(fixture);
        const text = (): number => within('.ProseMirror p')[0].getBoundingClientRect().top;
        within('.cms-editor__scroll')[0].scrollTop = 60;
        await settle(fixture);
        expect(within('.cms-editor__scroll')[0].scrollTop, 'the subject: it is scrolled').toBe(60);
        const before = text();
        const fold = within('[data-test="cms-toolbar-tabs-fold"]')[0];
        fold.click();
        await settle(fixture);
        expect(within('.cms-toolbar-tabs__tools')).toEqual([]);
        expect(tabs(), 'the names stay').toEqual(['Home', 'Insert']);
        expect(Math.abs(text() - before), 'hidden').toBeLessThanOrEqual(1);
        await choose(fixture, 'insert');
        expect(shown(tools()).map(b => b.getAttribute('aria-label'))).toEqual(['block:table', 'format:link', 'block:footnote']);
        expect(Math.abs(text() - before), 'a press on a tab shows them').toBeLessThanOrEqual(1);
        // At the very beginning there is nothing to scroll back by: the page rises by the row, and comes back with it.
        const desk = within('.cms-editor__scroll')[0];
        desk.scrollTop = 0;
        await settle(fixture);
        const first = text();
        fold.click();
        await settle(fixture);
        expect(text(), 'the subject: it rose').toBeLessThan(first - 20);
        fold.click();
        await settle(fixture);
        expect(Math.abs(text() - first), 'and stands where it stood').toBeLessThanOrEqual(1);
        expect(desk.scrollTop).toBe(0);
    });

    it('a tool that opens something of its own closes the menu and hangs from its button', async () => {
        // Wider than a phone, and too narrow for Home: the row has its menu.
        const fixture = await mount(660);
        const anchors: unknown[] = [];
        vi.spyOn(TestBed.inject(EditorActionRegistry), 'dispatch').mockImplementation((_type, _params, ctx) => { anchors.push(ctx.anchor); return Promise.resolve(); });
        more().click();
        await settle(fixture);
        const inRow = shown(tools()).map(b => b.getAttribute('aria-label') ?? '');
        expect(inRow.slice(0, 4), 'used most, last to leave').toEqual(['Undo', 'Redo', 'format:bold', 'format:italic']);
        expect(labels(menu()!), 'the rare ones are first to leave').toEqual(expect.arrayContaining(['block:h1', 'block:h2', 'block:h3']));
        menu()!.querySelector<HTMLElement>('[aria-label="block:h1"]')!.click();
        await settle(fixture);
        expect(menu(), 'it stays for the next tool').not.toBeNull();
        expect(anchors).toEqual([more()]);
        const bold = shown(tools()).find(b => b.getAttribute('aria-label') === 'format:bold')!;
        bold.click();
        expect(anchors[1], 'in the row it hangs from itself').toBe(bold);
    });

    it('a wide editor has one row on each tab, a document\'s tools as in Word', async () => {
        const fixture = await mount(1100);
        expect(tools().offsetHeight).toBeLessThan(56);
        expect(within('.cms-toolbar-tabs__names')[0].getBoundingClientRect().bottom).toBeLessThanOrEqual(tools().getBoundingClientRect().top + 1);
        expect(shown(tools()).slice(0, 4).map(b => b.getAttribute('aria-label'))).toEqual(['Undo', 'Redo', 'format:bold', 'format:italic']);
        expect(within('.cms-toolbar-tabs__tools .cms-toolbar-row__entry:not([inert]) [aria-label="Font family"]').length).toBe(1);
        const home = labels(tools());
        await choose(fixture, 'insert');
        expect(new Set([...home, ...labels(tools())]).size).toBe(NODES.length + 3);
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
        const toolbar = tools().getBoundingClientRect();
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
        expect(tools().getBoundingClientRect().height).toBe(toolbar.height);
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
