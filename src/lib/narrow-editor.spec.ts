import { vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { Component } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { CoolmsEditorComponent } from './editor.component';
import { EDITOR_MANIFEST_PROVIDER, type EditorToolbarNodeManifest } from './editor.types';
import { provideCoolmsEditor } from './providers/provide-coolms-editor';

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
    const node = (id: string, icon: string): EditorToolbarNodeManifest => ({
        id, group: id.split(':')[0], priority: 10, icon, label: id, actionType: 'tiptap.toggleMark', actionParams: { mark: 'bold' }, extensions: ['bold'], stateKeys: [],
    });
    const NODES = [
        ...['bold', 'italic', 'underline', 'link', 'strike', 'superscript', 'subscript', 'alignLeft', 'alignCenter', 'alignRight'].map(n => node('format:' + n, 'bi-type-bold')),
        ...['h1', 'h2', 'h3', 'bulletList', 'orderedList', 'table', 'footnote'].map(n => node('block:' + n, 'bi-type-h1')),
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
        const zoom = bar.querySelector<HTMLElement>('.cms-editor__zoom')!.getBoundingClientRect();
        expect(button.right).toBeLessThanOrEqual(zoom.left);
        expect(zoom.left - button.right).toBeLessThan(20);
        expect(bar.getBoundingClientRect().right - zoom.right, 'the zoom stays at the end').toBeLessThan(20);
    });

    it('draws one row inside the screen, and every other tool in the menu at its end', async () => {
        const fixture = await mount(360);
        const toolbar = within('.cms-editor__toolbar')[0];
        expect(toolbar.offsetHeight).toBeLessThan(56);
        for (const button of toolbar.querySelectorAll('.cms-editor__btn')) {
            const box = button.getBoundingClientRect();
            expect(box.width, 'a finger hits it').toBeGreaterThanOrEqual(40);
            expect(box.right).toBeLessThanOrEqual(360);
        }
        const inRow = labels(toolbar).filter(l => l !== 'More formatting');
        expect(inRow.slice(0, 3)).toEqual(['format:bold', 'format:italic', 'format:underline']);

        toolbar.querySelector<HTMLElement>('[data-test="cms-editor-more"]')!.click();
        await settle(fixture);
        const panel = document.querySelector<HTMLElement>('[data-test="cms-editor-more-panel"]')!;
        expect([...inRow, ...labels(panel).filter(l => l !== 'Clear font')].sort()).toEqual(NODES.map(n => n.id).sort());
        expect(panel.querySelector('.cms-editor__font')).not.toBeNull();
        const box = panel.getBoundingClientRect();
        expect(box.left >= 0 && box.right <= window.innerWidth, `${box.left} to ${box.right}`).toBe(true);

        panel.querySelector<HTMLElement>('.cms-editor__btn')!.click();
        await settle(fixture);
        expect(document.querySelector('[data-test="cms-editor-more-panel"]')).toBeNull();
    });

    it('a wide editor keeps the whole toolbar and has no such menu', async () => {
        await mount(1100);
        expect(within('[data-test="cms-editor-more"]')).toEqual([]);
        expect(labels(within('.cms-editor__toolbar')[0]).filter(l => l !== 'Clear font').length).toBe(NODES.length);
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
        const field = within('.cms-editor__zoom-select')[0] as HTMLSelectElement;
        expect(Number(field.value) / 100).toBeCloseTo(before * 2 / (210 / 25.4 * 96), 1);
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
