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
import { readIndent, shownIndentAttributes, writeIndent } from './paragraph-indent';
import Bold from '@tiptap/extension-bold';
import { CoolmsTextStyle } from '../../text-style-mark';
import { CmsTextAlignExtension } from '../align/text-align-extension';
import { CmsListItem } from './list-item-format';
import { CmsBulletList, CmsOrderedList } from './outer-lists';
import { readMark } from './paragraph-mark';
import { readSpacing, shownSpacingAttributes, writeSpacing } from './paragraph-spacing';
import { ParagraphFormatHandler } from '../../actions/paragraph-format.handler';

describe("a paragraph's own format from a Word file", () => {
    it('reads and writes spacing and indent as the file states them, and nothing that is not', () => {
        expect(readSpacing('before:120 line:360:auto')).toEqual({ before: 120, line: { value: 360, rule: 'auto' } });
        expect(writeSpacing({ after: 0, line: { value: 280, rule: 'exact' } })).toBe('after:0 line:280:exact');
        expect(readIndent('left:720 hanging:360')).toEqual({ left: 720, hanging: 360 });
        expect(writeIndent({ left: 0 })).toBe('left:0');
        expect(readIndent('left:-284 right:-10 hanging:100'), 'into the margin').toEqual({ left: -284, right: -10, hanging: 100 });
        expect(readIndent('hanging:-100')).toBeNull();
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

        describe('the indent the file shows', () => {
            const shown = { addAttributes(this: { parent?: () => object }) { return { ...this.parent?.(), ...shownIndentAttributes() }; } };
            const open = (html: string): Editor => new Editor({
                extensions: [Document, Paragraph.extend(shown), Text, Heading.extend(shown), BulletList, CmsListItem, History, CmsParagraphFormatExtension],
                content: html,
            });
            const look = (selector = 'p'): string[] => {
                const { style } = editor.view.dom.querySelector(selector) as HTMLElement;
                return [style.marginLeft, style.marginRight, style.textIndent];
            };
            /** How far each item is moved from its list's step, in points; empty where it stands at the step. */
            const items = (): string[] => [...editor.view.dom.querySelectorAll('li')].map(({ style }) => /[(+ ](-?[\d.]+)pt/.exec(style.marginLeft)?.[1] ?? '');

            it('is drawn on a paragraph and a heading, into the margin too, and never saved', () => {
                editor = open('<h1 data-shown-indent="hanging:432">t</h1><p data-shown-indent="left:-284 right:100">x</p>');
                expect(look('h1')).toEqual(['0pt', '', '-21.6pt']);
                expect(look()).toEqual(['-14.2pt', '5pt', '']);
                expect(editor.getHTML()).toBe('<h1>t</h1><p>x</p>');
            });

            it('gives way side by side to what the paragraph states itself, and a side it states no more is not known', () => {
                editor = open('<p data-indent="right:100" data-shown-indent="left:720 right:100 hanging:360">x</p>');
                expect(look()).toEqual(['36pt', '5pt', '-18pt']);
                editor.commands.updateAttributes('paragraph', { ownIndent: 'firstLine:200' });
                expect(look(), 'a first line stands over a hanging one').toEqual(['36pt', '', '10pt']);
            });

            it('is not carried to another style or to a heading, and comes back when that is undone', () => {
                editor = open('<p data-style="Body" data-shown-indent="left:720">x</p>');
                editor.commands.setTextSelection(1);
                editor.commands.setParagraphStyle('Quote');
                expect(look()).toEqual(['', '', '']);
                editor.commands.setParagraphStyle('Body');
                expect(look()).toEqual(['36pt', '', '']);
                editor.commands.setNode('heading', { level: 2 });
                expect(look('h2')).toEqual(['', '', '']);
            });

            it('is where Increase indent starts, and Decrease never moves a paragraph out of the margin back into the page', () => {
                editor = open('<p data-shown-indent="left:720 hanging:360">x</p><p data-shown-indent="left:-284">y</p>');
                editor.chain().setTextSelection(1).indentParagraph(1).run();
                expect(editor.getHTML()).toContain('<p data-indent="left:1440">x</p>');
                expect(look()).toEqual(['72pt', '', '-18pt']);
                editor.chain().indentParagraph(-1).indentParagraph(-1).indentParagraph(-1).run();
                expect(editor.getHTML()).toContain('<p data-indent="left:0">x</p>');
                editor.chain().setTextSelection(4).indentParagraph(-1).run();
                expect(editor.getHTML()).toContain('<p>y</p>');
            });

            it('places an item in place of the list step, at the margin where it shows none', () => {
                editor = open('<ul><li data-shown-indent="left:1440 hanging:360">a<ul><li data-shown-indent="left:2160 hanging:360">b</li></ul></li></ul><ul><li data-shown-indent="left:0">c</li></ul><ul><li>d</li></ul>');
                expect(items()).toEqual(['72', '36', '0', '']);
                expect(look('li p'), 'the item is moved, not its text').toEqual(['', '', '']);
                expect(editor.getHTML()).not.toContain('indent');
            });

            it('gives an item that says none the place of the one before it, or after it for the first', () => {
                editor = open('<ul><li>a</li><li data-shown-indent="left:720">b</li><li>c</li><li data-indent="left:300" data-shown-indent="left:300">own</li><li>d</li><li data-shown-indent="left:1000">e</li><li>f</li></ul>');
                expect(items()).toEqual(['36', '36', '36', '15', '36', '50', '50']);
            });

            it('is given up by an item moved to another level, which stands with the items there, and is back on undo', () => {
                editor = open('<ul><li data-shown-indent="left:720">a<ul><li data-shown-indent="left:1440">b</li><li data-shown-indent="left:1440">c</li></ul></li></ul>');
                expect(items()).toEqual(['36', '36', '36']);
                const at = (text: string): number => {
                    let found = -1;
                    editor.state.doc.descendants((node, pos) => { if (node.text === text) found = pos; });
                    return found;
                };
                editor.chain().setTextSelection(at('c')).liftListItem('listItem').run();
                expect(items(), 'c stands with a').toEqual(['36', '36', '36']);
                expect(editor.view.dom.querySelectorAll(':scope > ul > li')).toHaveLength(2);
                editor.commands.sinkListItem('listItem');
                expect(items(), 'and with b again').toEqual(['36', '36', '36']);
                editor.chain().setTextSelection(at('a')).liftListItem('listItem').run();
                expect(look(':scope > p'), 'out of the list it stands at the margin').toEqual(['', '', '']);
                editor.commands.undo();
                expect(items()[0]).toBe('36');
            });
        });

        describe('a paragraph read from right to left', () => {
            const shown = { addAttributes(this: { parent?: () => object }) { return { ...this.parent?.(), ...shownIndentAttributes() }; } };
            const open = (html: string): Editor => new Editor({
                extensions: [Document, Paragraph.extend(shown), Text, Heading.extend(shown), CmsBulletList, CmsListItem, History, CmsParagraphFormatExtension],
                content: html,
            });
            const all = (selector: string): HTMLElement[] => [...editor.view.dom.querySelectorAll<HTMLElement>(selector)];
            const read = (selector: string): string[] => all(selector).map((one) => getComputedStyle(one).direction);
            /** How far in from the page's left and right edge each stands, in points. */
            const sides = (selector: string): number[][] => {
                const page = editor.view.dom.getBoundingClientRect();
                return all(selector).map((one) => {
                    const { left, right } = one.getBoundingClientRect();
                    return [left - page.left, page.right - right].map((px) => Math.round(px * 7.5) / 10);
                });
            };
            /** The list's step in points. */
            const step = 15;
            beforeEach(() => {
                const sheet = document.createElement('style');
                sheet.className = 'list-step';
                sheet.textContent = '.ProseMirror { width: 600px; } .ProseMirror ul { --cms-list-step: 20px; padding: 0 0 0 20px; margin: 0; } .ProseMirror li { display: list-item; }';
                document.head.append(sheet);
            });
            afterEach(() => { document.querySelector('style.list-step')?.remove(); editor.view.dom.parentElement?.remove(); });
            const onPage = (html: string): void => {
                editor = open(html);
                document.body.append(editor.view.dom.parentElement ?? editor.view.dom);
            };

            it('says so itself or by its style, and what is saved is only what it says itself', () => {
                onPage('<p dir="rtl">a</p><h2 dir="LTR">b</h2><p data-style="Quran" data-shown-dir="rtl">c</p><p dir="ltr" data-style="Quran">d</p><p dir="auto">e</p><p>f</p>');
                expect(read('p, h2')).toEqual(['rtl', 'ltr', 'rtl', 'ltr', 'ltr', 'ltr']);
                expect(editor.getHTML()).toBe('<p dir="rtl">a</p><h2 dir="ltr">b</h2><p data-style="Quran">c</p><p data-style="Quran" dir="ltr">d</p><p>e</p><p>f</p>');
            });

            it('is read as it says itself where its style says the other', () => {
                onPage('<p dir="ltr" data-style="Quran" data-shown-dir="rtl">a</p><p dir="rtl" data-style="Latin" data-shown-dir="ltr">b</p>');
                expect(read('p')).toEqual(['ltr', 'rtl']);
            });

            it('is read as before once it has another style, and goes with both halves of a split', () => {
                onPage('<p data-style="Quran" data-shown-dir="rtl">ab</p>');
                editor.chain().setTextSelection(2).splitBlock().run();
                expect(read('p')).toEqual(['rtl', 'rtl']);
                editor.commands.setParagraphStyle('Body');
                expect(read('p')).toEqual(['rtl', 'ltr']);
                editor.commands.setParagraphStyle('Quran');
                expect(read('p'), 'and with its own again').toEqual(['rtl', 'rtl']);
            });

            it('has its indent on the sides the file means, its first line from the right, and Increase indent moves it from there', () => {
                onPage('<p dir="rtl" data-indent="right:720 firstLine:360">x</p>');
                expect(sides('p')).toEqual([[0, 36]]);
                expect(getComputedStyle(all('p')[0]).textIndent).toBe('24px');
                editor.chain().setTextSelection(1).indentParagraph(1).run();
                expect(editor.getHTML()).toBe('<p data-indent="right:1440 firstLine:360" dir="rtl">x</p>');
                editor.chain().indentParagraph(-1).indentParagraph(-1).indentParagraph(-1).run();
                expect(editor.getHTML()).toBe('<p data-indent="right:0 firstLine:360" dir="rtl">x</p>');
            });

            it('as a list item has its marker on the right and stands in from there, by its indent or by the list\'s step', () => {
                onPage('<ul><li dir="rtl" data-shown-indent="right:720 hanging:360">a<ul><li dir="rtl" data-shown-indent="right:1440 hanging:360">b</li></ul></li></ul>'
                    + '<ul><li dir="rtl">c<ul><li dir="rtl">d</li></ul></li></ul>');
                expect(read('li')).toEqual(['rtl', 'rtl', 'rtl', 'rtl']);
                expect(sides('li p')).toEqual([[0, 36], [0, 72], [0, step], [0, 2 * step]]);
                expect(editor.getHTML()).toContain('<li><p dir="rtl">a</p>');
                expect(editor.getHTML()).not.toMatch(/<li [^>]*dir|indent|margin/);
            });

            it('as a list item whose file names no right indent stands at the right edge, not a step in', () => {
                // The second item stands where the first does; one that nothing is known of, in a list of its own, a step in.
                onPage('<ul><li dir="rtl" data-shown-indent="left:500">a</li><li dir="rtl">b</li></ul><p>between</p><ul><li dir="rtl">c</li></ul>');
                expect(sides('li p')).toEqual([[25, 0], [0, 0], [0, step]]);
            });

            it('and a second paragraph of an item, read the other way than its first, is read as it says', () => {
                onPage('<ul><li><p dir="rtl">a</p><p>b</p></li><li><p>c</p><p dir="rtl">d</p></li></ul>');
                expect(read('li')).toEqual(['rtl', 'ltr']);
                expect(read('li p')).toEqual(['rtl', 'ltr', 'ltr', 'rtl']);
            });

            it('and one read from the left inside it, and the other way round, each stand as they are read', () => {
                onPage('<ul><li dir="rtl">a<ul><li>b</li></ul></li><li>c<ul><li data-shown-indent="right:600" dir="rtl">d</li></ul></li></ul>');
                expect(read('li')).toEqual(['rtl', 'ltr', 'ltr', 'rtl']);
                expect(read('li p')).toEqual(['rtl', 'ltr', 'ltr', 'rtl']);
                expect(sides('li p')).toEqual([[0, step], [step, step], [step, 0], [0, 30]]);
            });

            it('new in a list or moved to another level stands with the items read the same way, and keeps its left indent', () => {
                onPage('<ul><li dir="rtl" data-shown-indent="right:720">a</li><li dir="rtl">b</li><li data-shown-indent="left:500">c</li><li dir="rtl" data-indent="left:100 right:300">d</li></ul>');
                expect(sides('li p')).toEqual([[0, 36], [0, 36], [25, 0], [5, 15]]);
                let at = -1;
                editor.state.doc.descendants((node, pos) => { if (node.text === 'd') at = pos; });
                editor.chain().setTextSelection(at).sinkListItem('listItem').run();
                expect(editor.getHTML()).toContain('<p data-indent="left:100" dir="rtl">d</p>');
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

        describe('items at a deeper level with none above them', () => {
            const open = (html: string): Editor => new Editor({
                extensions: [Document, Paragraph, Text, Heading, CmsBulletList, CmsOrderedList, CmsListItem, History, CmsParagraphFormatExtension], content: html,
            });
            /** Each paragraph's text and the lists it stands in, from the outside in: what a save reads of it. */
            const levels = (html = editor.getHTML()): string[] => {
                const read = document.createElement('div');
                read.innerHTML = html;
                return [...read.querySelectorAll('p')].map((p) => {
                    let lists = '';
                    for (let at = p.parentElement; at !== null; at = at.parentElement) lists = /^[UO]L$/.test(at.tagName) ? `${at.tagName[0]}${lists}` : lists;
                    return `${p.textContent}:${lists}`;
                });
            };
            const caretIn = (text: string): void => {
                let at = 0;
                editor.state.doc.descendants((node, pos) => { if (node.isText && node.text === text) at = pos + 1; });
                expect(at, text).toBeGreaterThan(0);
                editor.commands.setTextSelection(at);
            };

            it.each([
                ['alone', '<ul><ul><li>a</li></ul></ul>', ['a:UU']],
                ['two levels down', '<ul><ul><ol><li>a</li></ol></ul></ul>', ['a:UUO']],
                ['before one of the outer list', '<ol><ul><li>a</li><li>b</li></ul><li>c</li></ol>', ['a:OU', 'b:OU', 'c:O']],
                ['each level by itself', '<ul><ol><ul><li>a</li></ul><li>b</li></ol><li>c</li></ul>', ['a:UOU', 'b:UO', 'c:U']],
                ['with a list of its own', '<ul><ul><li>a<ol><li>b</li></ol></li></ul></ul>', ['a:UU', 'b:UUO']],
                ['after text and inside an item', '<p>x</p><ul><li>y<ul><ul><li>a</li></ul></ul></li></ul>', ['x:', 'y:U', 'a:UUU']],
                ['and one that follows an item, which stands above it', '<ul><li>a</li><ul><li>b</li></ul></ul>', ['a:U', 'b:UU']],
            ])('keeps their level and their kind, and adds no item: %s', (_name, html, read) => {
                editor = open(html);
                expect(levels()).toEqual(read);
                const saved = editor.getHTML();
                expect(saved).not.toContain('data-outer-lists');
                editor.commands.setContent(saved);
                expect(editor.getHTML(), 'and opened again the same').toBe(saved);
            });

            it('keeps what each item carries, and where the numbers start', () => {
                editor = open('<ol start="4"><ul><li data-list="3" data-indent="left:1440">a</li></ul><li data-list="1">b</li></ol>');
                expect(editor.getHTML()).toBe('<ol><ul><li><p data-indent="left:1440" data-list="3">a</p></li></ul></ol><ol start="4"><li><p data-list="1">b</p></li></ol>');
            });

            it('reads no more levels than a Word list has, and no list named by anything but its element', () => {
                editor = open(`${'<ul>'.repeat(12)}<li>a</li>${'</ul>'.repeat(12)}<ul data-outer-lists="script"><li>b</li></ul>`);
                expect(levels()).toEqual([`a:${'U'.repeat(9)}`, 'b:U']);
            });

            it('move out level by level, those around them stay, and undo brings them back', () => {
                const html = '<ul><ol><li data-list="3">a</li><li data-list="3" data-indent="left:900 right:20">b</li><li data-list="3">c</li></ol></ul>';
                editor = open(html);
                const before = editor.getHTML();
                caretIn('b');
                expect(editor.can().liftListItem('listItem')).toBe(true);
                editor.commands.liftListItem('listItem');
                expect(levels()).toEqual(['a:UO', 'b:O', 'c:UO']);
                expect(editor.getHTML(), 'the indent was of the level it left').toContain('<ol><li><p data-indent="right:20" data-list="3">b</p></li></ol>');
                editor.commands.liftListItem('listItem');
                expect(levels()).toEqual(['a:UO', 'b:', 'c:UO']);
                expect(editor.getHTML()).toContain('<p data-indent="right:20" data-list-off="">b</p>');
                // One or two steps back, by how close together the two were made.
                editor.commands.undo();
                editor.commands.undo();
                expect(editor.getHTML()).toBe(before);
            });

            it('move in and out below each other, split and change kind as any others', () => {
                editor = open('<ul><ul><li>a</li><li>b</li></ul></ul>');
                caretIn('b');
                editor.commands.sinkListItem('listItem');
                expect(levels()).toEqual(['a:UU', 'b:UUU']);
                editor.commands.liftListItem('listItem');
                expect(levels()).toEqual(['a:UU', 'b:UU']);
                editor.chain().splitListItem('listItem').insertContent('c').run();
                expect(levels()).toEqual(['a:UU', 'b:UU', 'c:UU']);
                editor.commands.toggleOrderedList();
                expect(levels()).toEqual(['a:UO', 'b:UO', 'c:UO']);
            });

            it('are not joined to a list beside them that is now of their kind, nor it to them', () => {
                editor = open('<ul><ul><li>a</li></ul></ul><ol><li>b</li></ol>');
                caretIn('a');
                editor.commands.toggleOrderedList();
                expect(levels()).toEqual(['a:UO', 'b:O']);
                editor.commands.toggleBulletList();
                caretIn('b');
                expect(editor.can().toggleBulletList()).toBe(true);
                editor.commands.toggleBulletList();
                expect(levels()).toEqual(['a:UU', 'b:U']);
                editor.commands.toggleBulletList();
                expect(levels(), 'of its kind already, it leaves the list').toEqual(['a:UU', 'b:']);
            });

            it('stand a step further in for each list, with the marker of their own list', () => {
                editor = open('<ul><ul><li>a</li></ul><li>b</li></ul><ul><ul><li data-indent="left:1080">c</li></ul></ul>');
                const sheet = document.createElement('style');
                sheet.textContent = '.items { font-size: 16px } .items ul { --cms-list-step: 1.5em; padding-left: 1.5em }';
                document.head.append(sheet);
                document.body.append(editor.view.dom);
                editor.view.dom.classList.add('items');
                const page = editor.view.dom.getBoundingClientRect().left;
                expect([...editor.view.dom.querySelectorAll('p')].map((p) => Math.round(p.getBoundingClientRect().left - page))).toEqual([48, 24, 72]);
                editor.view.dom.remove();
                sheet.remove();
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
                expect(editor.getHTML(), 'and is said to be out of it').toMatch(/^<p data-list-off="">a<\/p>/);
                expect(lists().slice(1)).toEqual(['3', '3', null]);
                editor.commands.undo();
                expect(lists(), 'and back on undo').toEqual(['3', '3', '3', null]);
                expect(editor.getHTML()).not.toContain('data-list-off');
                editor.chain().setTextSelection(editor.state.doc.content.size - 3).liftListItem('listItem').run();
                expect(editor.getHTML(), 'an item of no list of the file is not marked').toMatch(/<p>ef<\/p>$/);
            });

            it('ends for an empty item left with Enter', () => {
                editor = open('<ul><li data-list="3">ab</li></ul>');
                editor.commands.setTextSelection(5);
                editor.commands.enter();
                editor.commands.enter();
                expect(editor.getHTML()).toBe('<ul><li><p data-list="3">ab</p></li></ul><p data-list-off=""></p>');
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

            it('says whether the item names it itself, for as long as it is in it and in this document', () => {
                const own = (of = editor): number => (of.getHTML().match(/<p data-list="3" data-list-own="">/g) ?? []).length;
                editor = open('<ul><li data-list="3" data-list-own="">ab</li><li data-list="3">cd</li></ul>');
                expect(editor.getHTML()).toBe('<ul><li><p data-list="3" data-list-own="">ab</p></li><li><p data-list="3">cd</p></li></ul>');
                editor.chain().setTextSelection(4).splitListItem('listItem').sinkListItem('listItem').run();
                expect(own(), 'both halves, at either level').toBe(2);
                moved(editor, editor);
                expect(own(), 'a copy in this document').toBeGreaterThan(2);
                const other = open('<p>x</p>');
                moved(editor, other);
                expect(other.getHTML()).not.toContain('data-list');
                other.destroy();
                editor.chain().setTextSelection(3).liftListItem('listItem').run();
                expect(editor.getHTML()).toMatch(/^<p data-list-off="">a<\/p>/);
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
            for (const none of ['', 'A\u0007', 'x'.repeat(254), 7]) run({ style: none });
            expect(editor.getHTML()).toBe('<p data-spacing="before:120 after:0 line:360:auto">a</p>');
            run({ style: 'Quote' });
            expect(editor.getHTML()).toBe('<p data-style="Quote" data-spacing="before:120 after:0 line:360:auto">a</p>');
            run({ lineSpacing: null });
            expect(editor.getHTML()).toBe('<p data-style="Quote" data-spacing="before:120 after:0">a</p>');
            // A style id is any text a file can hold, as the server takes them. The signs of a page in it stay text.
            for (const id of ['Heading1.Char', 'Body Text', '\u0426\u0438\u0442\u0430\u0442\u0430', 'Quote"><script>x</script><p title="']) {
                run({ style: id });
                const page = new DOMParser().parseFromString(editor.getHTML(), 'text/html');
                expect([...page.body.querySelectorAll('*')].map(one => [one.localName, one.getAttribute('data-style')]), id).toEqual([['p', id]]);
            }
        });
    });
});
