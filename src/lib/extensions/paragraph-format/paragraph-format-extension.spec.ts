import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import Heading from '@tiptap/extension-heading';
import BulletList from '@tiptap/extension-bullet-list';
import ListItem from '@tiptap/extension-list-item';
import { CmsParagraphFormatExtension, paragraphFormatStyle, readIndent, readSpacing, writeIndent, writeSpacing } from './paragraph-format-extension';
import { ParagraphFormatHandler } from '../../actions/paragraph-format.handler';

describe("a paragraph's own format from a Word file", () => {
    it('reads and writes spacing and indent as the file states them, and nothing that is not', () => {
        expect(readSpacing('before:120 line:360:auto')).toEqual({ before: 120, line: { value: 360, rule: 'auto' } });
        expect(writeSpacing({ after: 0, line: { value: 280, rule: 'exact' } })).toBe('after:0 line:280:exact');
        expect(readIndent('left:720 hanging:360')).toEqual({ left: 720, hanging: 360 });
        expect(writeIndent({ left: 0 })).toBe('left:0');
        for (const bad of ['before:1;color:red', 'line:240:url(x)', 'left:1:2', 'top:5']) {
            expect(readSpacing(bad) ?? readIndent(bad), bad).toBeNull();
        }
        expect(readIndent('firstLine:200 hanging:200')).toBeNull();
        expect(paragraphFormatStyle({ before: 240 }, { left: 720, firstLine: 360 })).toBe('margin-top: 12pt; margin-left: 36pt; text-indent: 18pt');
    });

    describe('in the editor', () => {
        let editor: Editor;
        const make = (html: string): Editor => new Editor({ extensions: [Document, Paragraph, Text, Heading, BulletList, ListItem, CmsParagraphFormatExtension], content: html });
        afterEach(() => editor.destroy());

        it('keeps the style, the spacing and the indent and writes them back as they came', () => {
            editor = make('<p data-style="BodyText" data-spacing="after:160" data-indent="left:360">x</p><h2 data-style="Heading2">h</h2>');
            expect(editor.getHTML()).toBe('<p data-style="BodyText" data-spacing="after:160" data-indent="left:360">x</p><h2 data-style="Heading2">h</h2>');
        });

        it('draws the spacing and the indent on the page and saves none of the drawing', () => {
            editor = make('<p data-spacing="before:240" data-indent="left:720">x</p>');
            const p = editor.view.dom.querySelector('p') as HTMLElement;
            expect([p.style.marginTop, p.style.marginLeft]).toEqual(['12pt', '36pt']);
            expect(editor.getHTML()).not.toContain('margin');
        });

        it('moves a paragraph in by half an inch a press and back out, never past the margin, and leaves a list item to its list', () => {
            editor = make('<p>a</p><ul><li><p>b</p></li></ul>');
            const run = (params: Record<string, unknown>): void => new ParagraphFormatHandler().execute(params, { editor } as never);
            editor.commands.setTextSelection(1);
            run({ indent: 1 }); run({ indent: 1 });
            expect(editor.getHTML()).toContain('<p data-indent="left:1440">a</p>');
            run({ indent: -1 }); run({ indent: -1 }); run({ indent: -1 });
            expect(editor.getHTML()).toContain('<p data-indent="left:0">a</p>');
            editor.commands.setTextSelection(editor.state.doc.content.size - 3);
            run({ indent: 1 });
            expect(editor.getHTML()).toContain('<li><p>b</p></li>');
        });

        it('sets the line spacing the toolbar offers, keeps the spacing before and after, and sets a style; anything else is ignored', () => {
            editor = make('<p data-spacing="before:120 after:0">a</p>');
            const run = (params: Record<string, unknown>): void => new ParagraphFormatHandler().execute(params, { editor } as never);
            editor.commands.setTextSelection(1);
            run({ lineSpacing: 360 });
            expect(editor.getHTML()).toBe('<p data-spacing="before:120 after:0 line:360:auto">a</p>');
            run({ lineSpacing: 300 });
            run({ style: 'Quote"><script>' });
            expect(editor.getHTML()).toBe('<p data-spacing="before:120 after:0 line:360:auto">a</p>');
            run({ style: 'Quote' });
            expect(editor.getHTML()).toBe('<p data-style="Quote" data-spacing="before:120 after:0 line:360:auto">a</p>');
            run({ lineSpacing: null });
            expect(editor.getHTML()).toBe('<p data-style="Quote" data-spacing="before:120 after:0">a</p>');
            // A style id may hold a dot, as the server reads them (Heading1.Char); a space never.
            run({ style: 'Heading1.Char' });
            expect(editor.getHTML()).toContain('data-style="Heading1.Char"');
            run({ style: 'Body Text' });
            expect(editor.getHTML()).toContain('data-style="Heading1.Char"');
        });
    });
});
