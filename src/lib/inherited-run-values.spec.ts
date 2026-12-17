import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Heading from '@tiptap/extension-heading';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { TextSelection } from '@tiptap/pm/state';
import { CoolmsEditorComponent } from './editor.component';
import { EDITOR_MANIFEST_PROVIDER } from './editor.types';
import { INHERITED_ATTRIBUTE, InheritedRunValuesExtension, inheritedStyle, parseInherited } from './inherited-run-values';
import { provideCoolmsEditor } from './providers/provide-coolms-editor';
import { CoolmsTextStyle } from './text-style-mark';

/** The server's `data-inherited` JSON for a run, as `InheritedRunProperties::toArray()` writes it. */
const declared = (family: string, size: number | null, extra: Record<string, unknown> = {}): string => JSON.stringify({
    fontFamily: { ascii: family, hAnsi: family, eastAsia: null, cs: null },
    fontSize: size, color: null, bold: false, italic: false, ...extra,
});
const attr = (json: string): string => json.replace(/"/g, '&quot;');

/**
 * What a run shows where it sets nothing is what Word resolves through its chain, declared by the server on paragraphs,
 * headings and character-styled runs. The editor keeps the declaration exactly, shows it on the canvas, and its toolbar
 * shows it lighter where the run sets nothing; a toolbar change sets the run alone.
 */
describe('the values a run inherits', () => {
    it('are read from the server\'s JSON, each checked', () => {
        expect(parseInherited(declared('Calibri', 11, { color: 'ff0000', bold: true }))).toEqual({
            fontFamily: 'Calibri', fontSize: 11, color: '#FF0000', bold: true, italic: false,
        });
        expect(parseInherited(declared('x";}body{color:red', 11))?.fontFamily).toBeNull();
        expect(parseInherited(declared('Calibri', 4000))?.fontSize).toBeNull();
        expect(parseInherited(declared('Calibri', 11, { color: 'red' }))?.color).toBeNull();
        expect(parseInherited('{not json')).toBeNull();
        expect(parseInherited(null)).toBeNull();
    });

    it('are shown as custom properties, so a run\'s own style on the same element wins', () => {
        const style = inheritedStyle(parseInherited(declared('Calibri', 11, { bold: true })));
        expect(style).toBe('--cms-inherited-font-family: "Calibri"; --cms-inherited-font-size: 11pt; --cms-inherited-font-weight: 700');
        expect(inheritedStyle(parseInherited(declared('Calibri', null)))).not.toContain('font-weight');
    });

    describe('through the editor\'s schema', () => {
        let element: HTMLElement;
        const units = [Document, Paragraph, Text, Heading, CoolmsTextStyle, InheritedRunValuesExtension];
        const roundTrip = (html: string): string => {
            const editor = new Editor({ element, extensions: units, content: html });
            const out = editor.getHTML();
            editor.destroy();
            return out;
        };

        beforeEach(() => {
            element = document.createElement('div');
            document.body.appendChild(element);
        });
        afterEach(() => element.remove());

        it('a paragraph and a heading keep their declaration exactly as it came', () => {
            const json = declared('Cambria', 14);
            const out = roundTrip(`<h2 ${INHERITED_ATTRIBUTE}="${attr(json)}">Title</h2><p ${INHERITED_ATTRIBUTE}="${attr(json)}">x</p>`);
            const kept = Array.from(new DOMParser().parseFromString(out, 'text/html').querySelectorAll(`[${INHERITED_ATTRIBUTE}]`));
            expect(kept.map(el => el.tagName)).toEqual(['H2', 'P']);
            expect(kept.map(el => el.getAttribute(INHERITED_ATTRIBUTE))).toEqual([json, json]);
        });

        it('a character-styled run with nothing of its own is not stripped', () => {
            const json = declared('Consolas', 9);
            const out = roundTrip(`<p>a <span ${INHERITED_ATTRIBUTE}="${attr(json)}">code</span> b</p>`);
            const span = new DOMParser().parseFromString(out, 'text/html').querySelector('span');
            expect(span?.textContent).toBe('code');
            expect(span?.getAttribute(INHERITED_ATTRIBUTE)).toBe(json);
        });

        it('a run keeps the character style it names in its file, with and without a look of its own', () => {
            const out = roundTrip('<p><span data-character-style="Loud">a</span> <span style="color: rgb(255, 0, 0)" data-character-style="Emphasis1">b</span> c</p>');
            const spans = Array.from(new DOMParser().parseFromString(out, 'text/html').querySelectorAll('span'));
            expect(spans.map(el => [el.textContent, el.getAttribute('data-character-style')])).toEqual([['a', 'Loud'], ['b', 'Emphasis1']]);
            expect(spans[1].style.color).toBe('rgb(255, 0, 0)');
        });
    });

    describe('in the toolbar', () => {
        let originalResizeObserver: typeof ResizeObserver;

        type Toolbar = {
            fontFamily(): string; fontFamilyInherited(): boolean;
            fontSize(): string; fontSizeInherited(): boolean;
            setFontSize(value: string): void; clearFont(): void;
        };

        beforeEach(() => {
            originalResizeObserver = window.ResizeObserver;
            window.ResizeObserver = class {
                observe(): void { /* nothing to fit in a spec */ }
                unobserve(): void { /* nothing observed */ }
                disconnect(): void { /* nothing observed */ }
            } as unknown as typeof ResizeObserver;
            TestBed.configureTestingModule({
                providers: [
                    provideCoolmsEditor(),
                    { provide: EDITOR_MANIFEST_PROVIDER, useValue: { getProfile: () => ({ contributors: [], allowedWidgets: [] }) } },
                ],
            });
        });
        afterEach(() => {
            window.ResizeObserver = originalResizeObserver;
        });

        const tiptapOf = (fixture: ComponentFixture<CoolmsEditorComponent>): Editor | undefined =>
            (fixture.componentInstance as unknown as { tiptap: Editor | undefined }).tiptap;

        async function mount(html: string): Promise<{ fixture: ComponentFixture<CoolmsEditorComponent>; editor: Editor; bar: Toolbar }> {
            const fixture = TestBed.createComponent(CoolmsEditorComponent);
            fixture.componentRef.setInput('profile', 'document');
            fixture.componentRef.setInput('preserveDocumentFormatting', true);
            fixture.componentInstance.content.set(html);
            fixture.detectChanges();
            await fixture.whenStable();
            for (let i = 0; i < 50 && tiptapOf(fixture) === undefined; i++) {
                await new Promise(resolve => setTimeout(resolve, 0));
            }
            const editor = tiptapOf(fixture);
            expect(editor, 'the subject: a mounted editor').toBeDefined();
            return { fixture, editor: editor!, bar: fixture.componentInstance as unknown as Toolbar };
        }

        function caretIn(fixture: ComponentFixture<CoolmsEditorComponent>, editor: Editor, text: string): void {
            let at = -1;
            editor.state.doc.descendants((node, pos) => {
                if (at < 0 && node.isText && node.text?.includes(text)) at = pos + node.text.indexOf(text) + 1;
            });
            editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at)));
            fixture.detectChanges();
        }

        const para = declared('Cambria', 12);
        const charStyle = declared('Consolas', 9);
        const DOC = `<p ${INHERITED_ATTRIBUTE}="${attr(para)}">plain <span ${INHERITED_ATTRIBUTE}="${attr(charStyle)}">code</span></p>`;

        it('shows the paragraph\'s values, lighter, where the run sets nothing', async () => {
            const { fixture, editor, bar } = await mount(DOC);
            caretIn(fixture, editor, 'plain');
            expect(bar.fontFamily()).toBe('Cambria');
            expect(bar.fontSize()).toBe('12');
            expect(bar.fontFamilyInherited()).toBe(true);
            expect(bar.fontSizeInherited()).toBe(true);
        });

        it('shows a character-styled run\'s own resolved values over its paragraph\'s', async () => {
            const { fixture, editor, bar } = await mount(DOC);
            caretIn(fixture, editor, 'code');
            expect(bar.fontFamily()).toBe('Consolas');
            expect(bar.fontSize()).toBe('9');
        });

        it('a size set in the toolbar is the run\'s own; the paragraph\'s and the style\'s declarations stay', async () => {
            const { fixture, editor, bar } = await mount(DOC);
            caretIn(fixture, editor, 'code');
            editor.commands.setTextSelection({ from: editor.state.selection.from - 1, to: editor.state.selection.from + 3 });
            bar.setFontSize('14');
            fixture.detectChanges();
            expect(bar.fontSize()).toBe('14');
            expect(bar.fontSizeInherited()).toBe(false);

            const html = editor.getHTML();
            expect(html).toContain('font-size: 14pt');
            const out = new DOMParser().parseFromString(html, 'text/html');
            expect(out.querySelector('p')?.getAttribute(INHERITED_ATTRIBUTE)).toBe(para);
            expect(out.querySelector('span[style*="14pt"]')?.getAttribute(INHERITED_ATTRIBUTE)).toBe(charStyle);
        });

        it('Clear font clears what the run set and keeps its character style', async () => {
            const { fixture, editor, bar } = await mount(DOC);
            caretIn(fixture, editor, 'code');
            editor.commands.setTextSelection({ from: editor.state.selection.from - 1, to: editor.state.selection.from + 3 });
            bar.setFontSize('14');
            bar.clearFont();
            fixture.detectChanges();

            const span = new DOMParser().parseFromString(editor.getHTML(), 'text/html').querySelector('span');
            expect(span?.getAttribute(INHERITED_ATTRIBUTE)).toBe(charStyle);
            expect(span?.getAttribute('style') ?? '').not.toContain('14pt');
            expect(bar.fontSize()).toBe('9');
        });
    });
});
