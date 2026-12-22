import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import Heading from '@tiptap/extension-heading';
import BulletList from '@tiptap/extension-bullet-list';
import ListItem from '@tiptap/extension-list-item';
import { CmsParagraphFormatExtension, paragraphFormatLook, readIndent, writeIndent } from './paragraph-format-extension';
import Bold from '@tiptap/extension-bold';
import { CoolmsTextStyle } from '../../text-style-mark';
import { readMark } from './paragraph-mark';
import { readSpacing, shownSpacingAttributes, writeSpacing } from './paragraph-spacing';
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
        expect(paragraphFormatLook({ before: 240 }, { left: 720, firstLine: 360 })).toEqual({ style: 'margin-top: 12pt; margin-left: 36pt; text-indent: 18pt' });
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

        describe('the spacing the file shows', () => {
            const shown = { addAttributes(this: { parent?: () => object }) { return { ...this.parent?.(), ...shownSpacingAttributes() }; } };
            const open = (html: string): Editor => new Editor({
                extensions: [Document, Paragraph.extend(shown), Text, Heading.extend(shown), BulletList, ListItem, CmsParagraphFormatExtension],
                content: html,
            });
            const look = (selector = 'p'): string[] => {
                const { style } = editor.view.dom.querySelector(selector) as HTMLElement;
                return [style.marginTop, style.marginBottom, style.getPropertyValue('--cms-stated-line').trim()];
            };

            it('is drawn on a paragraph and a heading of the body, and never saved', () => {
                editor = open('<h1 data-shown-spacing="before:240 after:80 line:278:auto">t</h1><p data-shown-spacing="before:0 after:160 line:278:auto">x</p>');
                expect(look('h1')).toEqual(['12pt', '4pt', '1.39']);
                expect(look()).toEqual(['0pt', '8pt', '1.39']);
                expect(editor.getHTML()).toBe('<h1>t</h1><p>x</p>');
            });

            it('gives way to line spacing a person sets, and keeps the space before and after', () => {
                editor = open('<p data-shown-spacing="before:0 after:160 line:278:auto">x</p>');
                editor.commands.setTextSelection(1);
                editor.commands.setLineSpacing(480);
                expect(look()).toEqual(['0pt', '8pt', '2.4']);
                editor.commands.setLineSpacing(null);
                expect(look()).toEqual(['0pt', '8pt', '1.39']);
            });

            it('no longer knows a part the paragraph stated itself and states no more', () => {
                editor = open('<p data-spacing="line:480:auto" data-shown-spacing="before:0 after:160 line:480:auto">x</p>');
                editor.commands.setTextSelection(1);
                editor.commands.setLineSpacing(null);
                expect(look()).toEqual(['0pt', '8pt', '']);
            });

            it('is not carried to another style or to a heading, and comes back when that is undone', () => {
                editor = open('<p data-style="Body" data-shown-spacing="before:0 after:160 line:278:auto">x</p>');
                editor.commands.setTextSelection(1);
                editor.commands.setParagraphStyle('Quote');
                expect(look()).toEqual(['', '', '']);
                editor.commands.setParagraphStyle('Body');
                expect(look()).toEqual(['0pt', '8pt', '1.39']);
                editor.commands.setNode('heading', { level: 2 });
                expect(look('h2')).toEqual(['', '', '']);
            });

            it('stays with both halves of a split paragraph, and is left to the list in a list item', () => {
                editor = open('<p data-shown-spacing="before:0 after:160 line:278:auto">ab</p><ul><li><p data-shown-spacing="before:0 after:160 line:278:auto">c</p></li></ul>');
                editor.chain().setTextSelection(2).splitBlock().run();
                expect(look('p + p')).toEqual(['0pt', '8pt', '1.39']);
                expect(look('li p')).toEqual(['', '', '']);
            });
        });

        describe('the mark of a paragraph', () => {
            const open = (html: string): Editor => new Editor({
                extensions: [Document, Paragraph, Text, Heading, Bold, CoolmsTextStyle, CmsParagraphFormatExtension], content: html,
            });
            const look = (index: number): string[] => {
                const { style } = editor.view.dom.children[index] as HTMLElement;
                return [style.fontSize, style.fontWeight, style.fontFamily.replace(/"/g, '')];
            };

            it('states a size, a weight and a font, and nothing a style could break out on', () => {
                expect(readMark('size:10.5 sizeCs:12 bold boldCs font:Times_New_Roman fontCs:Arial'))
                    .toEqual({ fontFamily: 'Times New Roman', fontSize: 10.5, color: null, bold: true, italic: false });
                for (const bad of ['', 'sizeCs:12 kern:14', 'size:1e3', 'size:16;color:red', 'font:"x";color:red', null, 7]) {
                    expect(readMark(bad), String(bad)).toBeNull();
                }
            });

            it('is as tall as an empty paragraph is drawn, is left alone by words, and is written back as it came', () => {
                const html = '<p data-mark="size:16 sizeCs:16 bold font:Arial"></p><p data-mark="size:16">words</p>';
                editor = open(html);
                expect(look(0)).toEqual(['16pt', '700', 'Arial']);
                expect(look(1)).toEqual(['', '', '']);
                expect(editor.getHTML()).toBe(html);
            });

            it('gives its look to what is typed into the empty paragraph, unless the person chose another', () => {
                editor = open('<p>a</p><p data-mark="size:16 bold"></p>');
                editor.commands.setTextSelection(4);
                editor.view.dispatch(editor.state.tr.insertText('b'));
                expect(editor.getHTML()).toContain('<p data-mark="size:16 bold"><strong><span style="font-size: 16pt;">b</span></strong></p>');

                editor.commands.setContent('<p>a</p><p data-mark="size:16 bold"></p>');
                editor.commands.setTextSelection(4);
                editor.commands.toggleBold();
                editor.view.dispatch(editor.state.tr.insertText('b'));
                expect(editor.getHTML()).toContain('<p data-mark="size:16 bold"><span style="font-size: 16pt;">b</span></p>');
            });

            it('stays with both halves of a split paragraph', () => {
                editor = open('<p data-mark="size:16">ab</p>');
                editor.chain().setTextSelection(3).splitBlock().run();
                expect(editor.getHTML()).toBe('<p data-mark="size:16">ab</p><p data-mark="size:16"></p>');
                expect(look(1)[0]).toBe('16pt');
            });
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
