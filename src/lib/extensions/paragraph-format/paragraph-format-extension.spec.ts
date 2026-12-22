import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import Heading from '@tiptap/extension-heading';
import BulletList from '@tiptap/extension-bullet-list';
import ListItem from '@tiptap/extension-list-item';
import OrderedList from '@tiptap/extension-ordered-list';
import History from '@tiptap/extension-history';
import { CmsParagraphFormatExtension, paragraphFormatLook } from './paragraph-format-extension';
import { readIndent, writeIndent } from './paragraph-indent';
import Bold from '@tiptap/extension-bold';
import { CoolmsTextStyle } from '../../text-style-mark';
import { CmsTextAlignExtension } from '../align/text-align-extension';
import { CmsListItem } from './list-item-format';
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

            it('stays with both halves of a split paragraph, and with one made a list item, as the file will show it', () => {
                editor = open('<p data-shown-spacing="before:0 after:160 line:278:auto">ab</p><ul><li><p data-shown-spacing="before:0 after:160 line:278:auto">c</p></li></ul>');
                editor.chain().setTextSelection(2).splitBlock().run();
                expect(look('p + p')).toEqual(['0pt', '8pt', '1.39']);
                expect(look('li p')).toEqual(['0pt', '8pt', '1.39']);
            });
        });

        describe('a list item, which a file writes as one paragraph', () => {
            const shown = { addAttributes(this: { parent?: () => object }) { return { ...this.parent?.(), ...shownSpacingAttributes() }; } };
            const open = (html: string): Editor => new Editor({
                extensions: [Document, Paragraph.extend(shown), Text, Heading.extend(shown), BulletList, CmsListItem, CmsTextAlignExtension, CmsParagraphFormatExtension],
                content: html,
            });
            const all = (selector: string): HTMLElement[] => [...editor.view.dom.querySelectorAll<HTMLElement>(selector)];

            it('hands its format to the paragraph it holds, which is what is saved', () => {
                editor = open('<ul><li data-style="L" data-spacing="after:0" data-indent="left:1080 hanging:360" data-tabs="left:2000" data-mark="size:12" style="text-align: center">one<ul><li>two</li></ul></li></ul>');
                expect(editor.getHTML()).toBe('<ul><li><p data-style="L" data-spacing="after:0" data-indent="left:1080 hanging:360" data-tabs="left:2000" data-mark="size:12" style="text-align: center;">one</p><ul><li><p>two</p></li></ul></li></ul>');
            });

            it('leaves what the paragraph inside it states, and an item without a format, as they stand', () => {
                editor = open('<ul><li data-style="Outer" data-mark="size:9"><p data-style="Inner">a</p></li><li><p>b</p></li><li>c</li></ul>');
                expect(editor.getHTML()).toBe('<ul><li><p data-style="Inner" data-mark="size:9">a</p></li><li><p>b</p></li><li><p>c</p></li></ul>');
            });

            it('shows its spacing, close to a neighbour of its style where the file asks, and the last one ends the list', () => {
                const item = '<li data-shown-spacing="before:60 after:120" data-shown-contextual="" data-style="L">x</li>';
                editor = open(`<ul>${item}${item}</ul><ul><li>y</li></ul>`);
                expect(all('p').map(({ style }) => [style.marginTop, style.marginBottom])).toEqual([['3pt', '0pt'], ['0pt', '6pt'], ['', '']]);
                expect(all('ul').map(({ style }) => style.marginBottom)).toEqual(['0px', '']);
                expect(editor.getHTML()).toBe('<ul><li><p data-style="L">x</p></li><li><p data-style="L">x</p></li></ul><ul><li><p>y</p></li></ul>');

                editor.commands.setTextSelection(4);
                editor.commands.setParagraphStyle('Other');
                expect(all('p')[1]!.style.marginTop, 'a neighbour of another style').toBe('3pt');
            });

            it('stands at the indent it states, marker and all, whatever the list steps before it', () => {
                editor = open('<ul><li data-indent="left:1080 hanging:360">a<ul><li data-indent="left:1440">b</li></ul></li><li>c</li></ul>');
                const sheet = document.createElement('style');
                sheet.textContent = '.items { font-size: 16px } .items ul { --cms-list-step: 1.5em; padding-left: 1.5em }';
                document.head.append(sheet);
                document.body.append(editor.view.dom);
                editor.view.dom.classList.add('items');
                const page = editor.view.dom.getBoundingClientRect().left;
                expect(all('p').map((p) => Math.round(p.getBoundingClientRect().left - page))).toEqual([72, 96, 24]);
                expect(all('p').map(({ style }) => [style.marginLeft, style.textIndent])).toEqual([['', ''], ['', ''], ['', '']]);
                editor.view.dom.remove();
                sheet.remove();
            });
        });

        describe('an item moved to another level', () => {
            const open = (html: string): Editor => new Editor({
                extensions: [Document, Paragraph, Text, BulletList, CmsListItem, History, CmsParagraphFormatExtension], content: html,
            });
            const indents = (): (string | null)[] => [...editor.view.dom.querySelectorAll('p')].map((p) => p.getAttribute('data-indent'));

            it('gives up the left indent of the level it left, keeps its right one, and has both back on undo', () => {
                editor = open('<ul><li data-indent="left:720">a</li><li data-indent="left:1080 hanging:360 right:150">b</li><li data-indent="left:900">c</li></ul>');
                editor.commands.setTextSelection(8);
                editor.commands.sinkListItem('listItem');
                expect(indents()).toEqual(['left:720', 'right:150', 'left:900']);
                editor.commands.undo();
                expect(indents()).toEqual(['left:720', 'left:1080 hanging:360 right:150', 'left:900']);
                editor.commands.liftListItem('listItem');
                expect(indents()).toEqual(['left:720', 'right:150', 'left:900']);
            });

            it('keeps its indent while it is typed in, split or given a style', () => {
                editor = open('<ul><li data-indent="left:1080">ab</li></ul>');
                editor.chain().setTextSelection(4).insertContent('x').splitListItem('listItem').run();
                editor.commands.setParagraphStyle('L');
                expect(indents()).toEqual(['left:1080', 'left:1080']);
            });
        });

        describe("the file's list an item is in", () => {
            const open = (html: string): Editor => new Editor({
                extensions: [Document, Paragraph, Text, Heading, BulletList, OrderedList, CmsListItem, History, CmsParagraphFormatExtension], content: html,
            });
            const lists = (of = editor): (string | null)[] => [...of.view.dom.querySelectorAll('p')].map((p) => p.getAttribute('data-list'));
            const three = '<ul><li data-list="3">ab</li><li data-list="3">cd</li><li>ef</li></ul>';
            const moved = (from: Editor, to: Editor): void => {
                const slice = from.state.doc.slice(1, from.state.doc.content.size - 1);
                const copied = from.view.serializeForClipboard(slice).dom.innerHTML;
                expect(copied, 'the number itself is not on the clipboard').not.toContain('data-list="3"');
                to.commands.setTextSelection(to.state.doc.content.size - 1);
                to.view.pasteHTML(copied);
            };

            it('is saved as it came, on the paragraph of the item, and a list that is taken off stays off', () => {
                editor = open(`${three}<p data-list-off="" data-style="L">p</p><h1 data-list-off="">h</h1>`);
                expect(editor.getHTML()).toBe('<ul><li><p data-list="3">ab</p></li><li><p data-list="3">cd</p></li><li><p>ef</p></li></ul>'
                    + '<p data-style="L" data-list-off="">p</p><h1 data-list-off="">h</h1>');
            });

            it('takes the new item of a split one, holds at another level and as another kind, and ends out of every list', () => {
                editor = open(three);
                editor.chain().setTextSelection(4).splitListItem('listItem').run();
                expect(lists()).toEqual(['3', '3', '3', null]);
                editor.commands.sinkListItem('listItem');
                editor.chain().setTextSelection(3).toggleOrderedList().run();
                expect(lists()).toEqual(['3', '3', '3', null]);
                editor.commands.liftListItem('listItem');
                expect(editor.getHTML()).toMatch(/^<p>a<\/p>/);
                expect(lists().slice(1)).toEqual(['3', '3', null]);
                editor.commands.undo();
                expect(lists(), 'and back on undo').toEqual(['3', '3', '3', null]);
            });

            it('ends for an empty item left with Enter', () => {
                editor = open('<ul><li data-list="3">ab</li></ul>');
                editor.commands.setTextSelection(5);
                editor.commands.enter();
                editor.commands.enter();
                expect(editor.getHTML()).toBe('<ul><li><p data-list="3">ab</p></li></ul><p></p>');
            });

            it('goes along with what is copied inside the document, and never into another one', () => {
                editor = open(three);
                moved(editor, editor);
                expect(lists().filter((list) => list === '3')).toHaveLength(4);
                expect(editor.getHTML()).not.toMatch(/data-list="(?!3")/);

                const other = open('<p>x</p>');
                moved(editor, other);
                expect(other.getText()).toContain('cd');
                expect(other.getHTML()).not.toContain('data-list');
                other.destroy();
            });

            it('stays off through a split and as a heading, and comes back with a style the person chooses', () => {
                editor = open('<p data-list-off="" data-style="L">ab</p>');
                editor.chain().setTextSelection(2).splitBlock().toggleHeading({ level: 1 }).run();
                expect(editor.getHTML()).toBe('<p data-style="L" data-list-off="">a</p><h1 data-style="L" data-list-off="">b</h1>');
                editor.commands.setParagraphStyle('Numbered');
                expect(editor.getHTML()).toBe('<p data-style="L" data-list-off="">a</p><h1 data-style="Numbered">b</h1>');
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
