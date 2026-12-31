import { onTestFinished, vi } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Dialog, DialogRef } from '@angular/cdk/dialog';
import { ApplicationInitStatus } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { of } from 'rxjs';
import { Editor, Extension, InputRule, type Mark, type Node } from '@tiptap/core';
import Blockquote from '@tiptap/extension-blockquote';
import Bold from '@tiptap/extension-bold';
import BulletList from '@tiptap/extension-bullet-list';
import Document from '@tiptap/extension-document';
import Heading from '@tiptap/extension-heading';
import History from '@tiptap/extension-history';
import Italic from '@tiptap/extension-italic';
import ListItem from '@tiptap/extension-list-item';
import OrderedList from '@tiptap/extension-ordered-list';
import Paragraph from '@tiptap/extension-paragraph';
import Strike from '@tiptap/extension-strike';
import Text from '@tiptap/extension-text';
import Underline from '@tiptap/extension-underline';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';

import Code from '@tiptap/extension-code';
import { CalloutNode } from './extensions/callout/callout-node';
import { cmsLink, linkAsRead } from './extensions/link/cms-link';
import { MathNode } from './extensions/math/math-node';
import { CmsTextAlignExtension } from './extensions/align/text-align-extension';
import { createCoolmsCodeBlock } from './extensions/code-block/code-block-lowlight';
import { CmsHardBreak } from './extensions/page-break/hard-break-node';
import { CmsTable } from './extensions/table/table-node';
import { CmsTableCell, CmsTableHeader } from './extensions/table/table-cell';
import { CmsTableRow } from './extensions/table/table-row';
import { DocumentImageNode } from './extensions/image/document-image-node';
import { FootnoteReferenceNode } from './extensions/footnote/footnote-reference-node';
import { PageBreakNode } from './extensions/page-break/page-break-node';
import { SectionBreakNode } from './extensions/page-break/section-break-node';
import { PageFieldNode } from './extensions/page-field/page-field-node';
import { SubscriptMark, SuperscriptMark } from './extensions/script-marks';
import { CoolmsTextStyle } from './text-style-mark';
import { CoolmsEditorComponent } from './editor.component';
import { EDITOR_MANIFEST_PROVIDER, type EditorToolbarNodeManifest } from './editor.types';
import { leftOut } from './left-out';
import { provideCoolmsEditor } from './providers/provide-coolms-editor';
import { EditorExtensionRegistry } from './registry/editor-extension-registry';
import { EditorLinkDialogComponent, EditorOpenLinkDialogHandler } from './actions/editor-open-link-dialog.handler';
import type { EditorActionContext } from './editor.types';

/**
 * The editor's SCHEMA is the third place a document can lose its formatting.
 *
 * One change made the PHP model round-trip through editor HTML without loss, and
 * Another built the endpoints that carry it. Between the two sits ProseMirror,
 * which does not ignore what it cannot model -- it STRIPS it. So a `.ddoc`
 * whose vocabulary the schema does not declare comes back poorer than it went
 * in, and the save writes the poorer version over the author's file.
 *
 * Every case below is a shape `DocumentHtmlWriter` really emits. The assertion
 * is the HTML back out of a real editor, because a claim about a `parseHTML`
 * declaration proves nothing about what the serializer writes.
 *
 * ## What was measured before this spec existed
 *
 * Five losses, each silent: `<u>` (nothing registered an underline mark at
 * all, though the paste cleanup emits one), `<img>` (page content uses media
 * widgets, so no image node existed), the table's own width/border/margin
 * attributes, `<br data-page-break>` (the marker went, the break became a line
 * break), and a span carrying ONLY a highlight.
 *
 *  A sixth was worse than a loss: `<sup data-footnote="3">` parsed as the
 * superscript MARK, so the digit stayed, the attribute went, and the document
 * looked right with a dead footnote in it.
 */
describe('the document vocabulary through the editor schema', () => {
    let element: HTMLElement;

    /**
     * The units a document surface mounts.
     *
     *  This list is not decoration -- it is the SCHEMA under test, and it has
     * to track what the `document-builder` profile really mounts. The editor
     * assembles its units from the profile's contributors, so withdrawing a
     * contributor unmounts its node, and mounting one here that production does
     * not is a test that passes for a shape the app would strip.
     *
     *  It said "callout, math, embed and grid claim no tag in this
 * vocabulary" and that stopped being true, when
     * `DocumentHtmlWriter` began emitting `<pre><code>` and
     * `<div class="callout ...">`. Math, embed and grid still claim none.
     */
    const documentExtensions = [
        Document, Paragraph, Text, History, CmsHardBreak,
        Bold, Italic, Strike, Underline, SuperscriptMark, SubscriptMark, Code,
        Heading, BulletList, OrderedList, ListItem, Blockquote,
        cmsLink(),
        CmsTable.configure({ resizable: true }), CmsTableRow, CmsTableHeader, CmsTableCell,
        PageBreakNode, CoolmsTextStyle,
        // The document vocabulary.
        createCoolmsCodeBlock(), CalloutNode, MathNode,
        // The ones the `preserveDocumentFormatting` switch adds.
        DocumentImageNode, FootnoteReferenceNode, PageFieldNode, CmsTextAlignExtension,
    ];

    const roundTrip = (html: string): string => {
        const editor = new Editor({ element, extensions: documentExtensions, content: html });
        const out = editor.getHTML();
        editor.destroy();

        return out;
    };

    beforeEach(() => {
        element = document.createElement('div');
        document.body.appendChild(element);
    });

    afterEach(() => {
        element.remove();
    });

    it('keeps the four run marks', () => {
        const html = '<p><strong>b</strong><em>i</em><u>u</u><s>s</s></p>';

        expect(roundTrip(html)).toBe(html);
    });

    /**
     *  The colour comes back as `rgb(255, 0, 0)`, not as the `#FF0000` that
     * went in -- `el.style.color` is the BROWSER's normalisation and there is no
     * way to read the original text back out of it.
     *
     * That is not a loss, and the assertion says so rather than pretending the
     * hex survives: `TextMapper::hex()` on the PHP side accepts `rgb()` and
     * `rgba()` as well as hex, so the model gets `FF0000` either way. It is a
     * real cross-boundary dependency, though -- this is the shape the PHP mapper
     * actually receives in production, which is why it has a test of its own.
     */
    it('keeps a run\'s font, size, colour and highlight', () => {
        const out = roundTrip(
            '<p><span style="font-family:Georgia;font-size:16pt;color:#FF0000;background-color:#FFFF00">x</span></p>',
        );

        expect(out).toContain('font-family: Georgia');
        expect(out).toContain('font-size: 16pt');
        expect(out).toContain('color: rgb(255, 0, 0)');
        expect(out).toContain('background-color: rgb(255, 255, 0)');
    });

    /**  A highlight ALONE used to match nothing and be stripped. */
    it('keeps a run carrying only a highlight', () => {
        expect(roundTrip('<p><span style="background-color:#FFFF00">x</span></p>'))
            .toContain('background-color: rgb(255, 255, 0)');
    });

    /**
 * THE assertion behind: a `<sup>` with no `data-footnote` is a
     * superscripted character, and one WITH it is a footnote reference. Both
     * are `<sup>`, and the schema has to tell them apart -- a spec covering
     * only one of them would pass while the other silently became the other.
     */
    it('keeps a bare superscript and a subscript', () => {
        expect(roundTrip('<p>12 m<sup>2</sup></p>')).toContain('<sup>2</sup>');
        expect(roundTrip('<p>H<sub>2</sub>O</p>')).toContain('<sub>2</sub>');
    });

    it('keeps a page number a page number, how it is written, and the format around it', () => {
        for (const html of [
            '<p>Page <span data-page-field="PAGE">7</span> of <span data-page-field="NUMPAGES">30</span>.</p>',
            '<p><strong><span data-page-field="PAGE" data-page-switches="\\* roman">vii</span></strong></p>',
            '<h2><em><u><span data-page-field="SECTIONPAGES">3</span></u></em></h2>',
            '<p>No number yet: <span data-page-field="PAGE"></span></p>',
        ]) {
            expect(roundTrip(html)).toBe(html);
        }
        expect(roundTrip('<p><span style="font-size: 9pt"><span data-page-field="page">7</span></span></p>'))
            .toBe('<p><span style="font-size: 9pt;"><span data-page-field="PAGE">7</span></span></p>');
        // A format on the span itself, as another program may paste it: the number is what counts.
        expect(roundTrip('<p><span data-page-field="PAGE" style="font-size: 9pt">7</span></p>'))
            .toBe('<p><span data-page-field="PAGE">7</span></p>');
    });

    it('takes any other field for the text it shows', () => {
        expect(roundTrip('<p>On <span data-page-field="DATE">1 May</span></p>')).toBe('<p>On 1 May</p>');
        expect(roundTrip('<p><span data-page-field="">7</span></p>')).toBe('<p>7</p>');
    });

    it('edits around a page number, which is one piece', () => {
        const editor = new Editor({
            element, extensions: documentExtensions, content: '<p>Page <span data-page-field="PAGE">12</span></p>',
        });
        const number = '<span data-page-field="PAGE">12</span>';
        editor.commands.insertContentAt(1, 'The ');
        editor.chain().selectAll().toggleBold().run();
        expect(editor.getHTML()).toBe(`<p><strong>The Page ${number}</strong></p>`);
        expect(editor.getText()).toBe('The Page 12');
        // In front of it, where a new paragraph begins with it.
        editor.chain().setTextSelection(10).splitBlock().run();
        expect(editor.getHTML()).toBe(`<p><strong>The Page </strong></p><p><strong>${number}</strong></p>`);
        editor.commands.deleteRange({ from: 12, to: 13 });
        expect(editor.getHTML(), 'one step takes all of it').toBe('<p><strong>The Page </strong></p><p></p>');
        editor.destroy();
    });

    it('keeps a soft hyphen and a hyphen that never ends a line through an edit', () => {
        const editor = new Editor({ element, extensions: documentExtensions, content: '<p>co\u00adop T\u2011shirt</p>' });
        editor.commands.insertContentAt(4, 'x');
        expect(editor.getHTML()).toBe('<p>co\u00adxop T\u2011shirt</p>');
        editor.destroy();
    });

    it('keeps an inline code mark', () => {
        expect(roundTrip('<p>Run <code>ls -la</code> first.</p>')).toContain('<code>ls -la</code>');
    });

    /**
     * The shape `DocumentHtmlWriter` emits for a run of `Code` paragraphs.
     *
     *  The NEWLINES are the assertion. A code block whose lines are joined
     * into one is a code block that no longer runs, and the loss would be
     * invisible in a "contains the text" check.
     */
    it('keeps a code block, lines and all', () => {
        const out = roundTrip('<pre><code>function f()\n{\n    return 1;\n}</code></pre>');

        expect(out).toContain('<pre>');
        expect(out).toContain('function f()');
        expect(out).toContain('    return 1;');
        expect(out.replace(/<[^>]+>/g, '').split('\n').length).toBe(4);
    });

    /**
     *  The callout is selected by its CLASS and typed by its ATTRIBUTE --
     * `parseHTML` matches `div.callout`, and `data-callout` carries which kind.
     * Two different keys for one fact, on two sides of the wire: the PHP mapper
     * reads the attribute and the schema reads the class. A writer emitting
     * only one of them produces a callout that one side keeps and the other
     * strips, which is why both are asserted here.
     */
    it('keeps a callout, its type and its paragraphs', () => {
        const out = roundTrip(
            '<div class="callout callout-warning" data-callout="warning"><p>First</p><p>Second</p></div>',
        );

        expect(out).toContain('data-callout="warning"');
        expect(out).toContain('First');
        expect(out).toContain('Second');
    });

    it('keeps each callout type distinct', () => {
        for (const type of ['note', 'warning', 'tip']) {
            const out = roundTrip(`<div class="callout callout-${type}" data-callout="${type}"><p>x</p></div>`);
            expect(out, `the ${type} callout`).toContain(`data-callout="${type}"`);
        }
    });

    /**
     * A formula, which is a span the schema has to claim BEFORE the text-style
     * mark does -- otherwise it comes back as prose carrying a class nobody
 * reads, which is the editor-side twin of the loss fixed in PHP.
     */
    it('keeps a formula as a formula', () => {
        const out = roundTrip('<p>Rate is <span class=katex-src data-display=0>a+b</span>.</p>');

        expect(out).toContain('katex-src');
        expect(out).toContain('a+b');
    });

    it('keeps a heading, a quote and a nested list', () => {
        expect(roundTrip('<h2>Section</h2>')).toContain('<h2>Section</h2>');
        expect(roundTrip('<blockquote><p>Quoted</p></blockquote>')).toContain('<blockquote>');

        const nested = roundTrip('<ul><li><p>Outer</p><ul><li><p>Inner</p></li></ul></li></ul>');
        expect(nested).toContain('Outer');
        expect(nested).toContain('Inner');
        // The nesting itself, not merely both texts: a flattened list would
        // still contain both words.
        expect(nested.indexOf('<ul>')).toBeLessThan(nested.lastIndexOf('<ul>'));
    });

    /**
     *  Including the ABSENCE of one. An unaligned paragraph must render no
     * `text-align` at all: absent means inherit, and inherit is the right
     * margin in a right-to-left document, so an editor that helpfully filled in
     * `left` would pin every paragraph of every imported document to one edge.
     */
    it('keeps every paragraph alignment, and adds none where there is none', () => {
        for (const align of ['left', 'center', 'right', 'justify']) {
            expect(roundTrip(`<p style="text-align: ${align}">x</p>`))
                .toContain(`text-align: ${align}`);
        }

        expect(roundTrip('<p>x</p>')).not.toContain('text-align');
    });

    it('keeps an alignment on a heading too', () => {
        expect(roundTrip('<h1 style="text-align: center">Title</h1>'))
            .toContain('text-align: center');
    });

    it('keeps a link', () => {
        expect(roundTrip('<p><a href="https://example.com/terms">terms</a></p>'))
            .toContain('href="https://example.com/terms"');
    });

    /**  The one that looked right and was dead. */
    it('keeps a footnote reference as a reference, not as superscript', () => {
        const out = roundTrip('<p>note<sup data-footnote="3">3</sup></p>');

        expect(out).toContain('data-footnote="3"');
    });

    it('keeps a plain superscript that is not a footnote', () => {
        const out = roundTrip('<p>x<sup>2</sup></p>');

        expect(out).toContain('<sup>2</sup>');
        expect(out).not.toContain('data-footnote');
    });

    it('keeps a block page break and a page break inside a paragraph', () => {
        expect(roundTrip('<hr data-page-break>')).toContain('data-page-break');

        //  Different thing, same marker: the `<br>` form is how OOXML breaks
        // a page mid-paragraph, and losing the attribute turns it into an
        // ordinary line break with the following text on the same page.
        const inline = roundTrip('<p>before<br data-page-break>after</p>');
        expect(inline).toContain('data-page-break');
        expect(inline).toContain('before');
        expect(inline).toContain('after');
    });

    it('keeps which floating tables a line break goes on below, and nothing the file format has not', () => {
        for (const side of ['all', 'left', 'right']) {
            expect(roundTrip(`<p>before<br data-clear="${side}">after</p>`)).toContain(`before<br data-clear="${side}">after`);
        }
        for (const plain of ['<br>', '<br data-clear="none">', '<br data-clear="both">', '<br data-clear="">']) {
            expect(roundTrip(`<p>before${plain}after</p>`), plain).toContain('before<br>after');
        }
    });

    it('keeps where a break goes on when it was not touched: in a cell, beside a new break, after an undo, and in a copy', () => {
        expect(roundTrip('<table><tbody><tr><td><p>a<br data-clear="left">b</p></td></tr></tbody></table>')).toContain('a<br data-clear="left">b');

        const editor = new Editor({
            element: document.createElement('div'), extensions: [Document, Paragraph, Text, History, CmsHardBreak], content: '<p>a<br data-clear="all">b</p>',
        });
        const breaks = (): string[] => editor.getHTML().match(/<br[^>]*>/g) ?? [];
        editor.chain().setTextSelection(3).setHardBreak().setTextSelection(2).setHardBreak().run();
        expect(breaks()).toEqual(['<br>', '<br data-clear="all">', '<br>']);

        editor.commands.undo();
        expect(breaks()).toEqual(['<br data-clear="all">']);
        editor.commands.deleteRange({ from: 2, to: 3 });
        expect(breaks()).toEqual([]);
        editor.commands.undo();
        expect(breaks()).toEqual(['<br data-clear="all">']);

        const { dom } = editor.view.serializeForClipboard(editor.state.doc.slice(1, 4));
        editor.commands.setTextSelection(4);
        editor.view.pasteHTML(dom.innerHTML);
        expect(breaks()).toEqual(['<br data-clear="all">', '<br data-clear="all">']);
        editor.destroy();
    });

    it('keeps which section a break ends: at opening, after an undo, and in a copy', () => {
        const host = document.createElement('div');
        const editor = new Editor({
            element: host,
            extensions: [Document, Paragraph, Text, History, SectionBreakNode],
            content: '<p>a</p><hr data-section-break="v1-0"><p>b</p><hr data-section-break><p>c</p>',
        });
        const breaks = (): string[] => editor.getHTML().match(/<hr[^>]*>/g) ?? [];
        const both = ['<hr data-section-break="v1-0">', '<hr data-section-break="">'];
        expect(breaks()).toEqual(both);

        editor.commands.deleteRange({ from: 3, to: 4 });
        expect(breaks()).toEqual(both.slice(1));
        editor.commands.undo();
        expect(breaks()).toEqual(both);

        const { dom } = editor.view.serializeForClipboard(editor.state.doc.slice(0, 7));
        editor.commands.setTextSelection(editor.state.doc.content.size - 1);
        editor.view.pasteHTML(dom.innerHTML);
        expect(breaks()).toEqual([...both, both[0]]);
        editor.destroy();
    });

    it('keeps an ordinary soft line break unmarked', () => {
        const out = roundTrip('<p>one<br>two</p>');

        expect(out).toContain('<br>');
        expect(out).not.toContain('data-page-break');
    });

    it('keeps a table\'s own width, border and cell margin', () => {
        const out = roundTrip(
            '<table data-width-twips="9000" data-border-eighths="0" data-border-color=""'
            + ' data-cell-margin-twips="0" data-cell-margin-horizontal-twips="0">'
            + '<tbody><tr><td colwidth="600"><p>cell</p></td></tr></tbody></table>',
        );

        expect(out).toContain('data-width-twips="9000"');
        //  Zero, not absent: a borderless table that came back stating
        // nothing gets the mapper's default border on the next save.
        expect(out).toContain('data-border-eighths="0"');
        expect(out).toContain('data-cell-margin-twips="0"');
        expect(out).toContain('data-cell-margin-horizontal-twips="0"');
        expect(out).toContain('colwidth="600"');
    });

    //  The two axes are kept APART. Both stated as the canvas paints them --
    // 6px vertical, 10px horizontal -- and a schema modelling only the older
    // attribute would drop the second on load and save a table that states one
 // margin, which is the state a later fix closed.
    it('keeps the cell margin\'s two axes apart', () => {
        const out = roundTrip(
            '<table data-width-twips="9000" data-cell-margin-twips="90"'
            + ' data-cell-margin-horizontal-twips="150">'
            + '<tbody><tr><td colwidth="600"><p>cell</p></td></tr></tbody></table>',
        );

        expect(out).toContain('data-cell-margin-twips="90"');
        expect(out).toContain('data-cell-margin-horizontal-twips="150"');
    });

    it('keeps a row height and a column width', () => {
        const out = roundTrip(
            '<table><tbody><tr data-height="20"><td colwidth="160"><p>a</p></td>'
            + '<td colwidth="440"><p>b</p></td></tr></tbody></table>',
        );

        expect(out).toContain('data-height="20"');
        expect(out).toContain('colwidth="160"');
        expect(out).toContain('colwidth="440"');
    });

    /**
     *  The marker is a row ATTRIBUTE and not a `<thead>` precisely because of
     * this trip. ProseMirror's table schema has no thead node -- it serialises
     * rows straight into a `<tbody>` -- so a `<thead>` parses fine and then
     * vanishes on the way out, taking "repeat at the top of every page" with it
     * on the author's first save.
     */
    it('keeps a header row that repeats on every page', () => {
        const out = roundTrip(
            '<table><tbody><tr data-repeat-header><th colwidth="600"><p>Item</p></th></tr>'
            + '<tr><td colwidth="600"><p>Widget</p></td></tr></tbody></table>',
        );

        expect(out).toContain('data-repeat-header');
        expect(out).toContain('<th');
        // The body row keeps neither -- a repeat written onto every row would
        // put the whole table at the top of each page.
        expect(out.match(/data-repeat-header/g)?.length).toBe(1);
        expect(out).toContain('<td');
    });

    it('keeps how the height of a row is meant, and that a row is not broken across pages', () => {
        const row = (marks: string, text: string): string => `<tr${marks}><td colwidth="600"><p>${text}</p></td></tr>`;
        const out = roundTrip('<table><tbody>' + row(' data-height="20" data-row-rule="exact"', 'Exact') + row(' data-height="20" data-row-rule="auto" data-cant-split', 'Whole')
            + row(' data-height="20" data-row-rule="other"', 'Floor') + '</tbody></table>');
        const said = [...new DOMParser().parseFromString(out, 'text/html').querySelectorAll('tr')].map((r) => [r.getAttribute('data-row-rule'), r.hasAttribute('data-cant-split'), r.dataset['height']]);

        expect(said).toEqual([['exact', false, '20'], ['auto', true, '20'], [null, false, '20']]);
    });

    /**
     * The two facts are separate, and this is the case that proves it: a
     * row-label column is header cells in rows that do not repeat. Fusing them
     * into one flag is the tempting simplification.
     */
    it('keeps a header cell in a row that does not repeat', () => {
        const out = roundTrip(
            '<table><tbody><tr><th colwidth="300"><p>Total</p></th>'
            + '<td colwidth="600"><p>12.00</p></td></tr></tbody></table>',
        );

        expect(out).toContain('<th');
        expect(out).toContain('<td');
        expect(out).not.toContain('data-repeat-header');
    });

    /** An image imported from a `.docx` has no address at all. */
    it('keeps an image, its size, and a data URI', () => {
        const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ'
            + 'AAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
        const out = roundTrip(`<p><img src="${src}" width="40" height="30"></p>`);

        expect(out).toContain('src="data:image/png;base64,');
        expect(out).toContain('width="40"');
        expect(out).toContain('height="30"');
    });

    it('keeps an image that has an address', () => {
        const out = roundTrip('<p><img src="/media/logo.png" width="40" height="30"></p>');

        expect(out).toContain('src="/media/logo.png"');
    });
});

/**
 * Underline as a profile unit. A profile may name 'underline' (a mail editor's
 * button), and the document surface loads the same mark unconditionally, so
 * one editor can be handed the unit from both sides; it must load it once.
 */
describe('underline named by a profile', () => {
    type Unit = Extension | Node | Mark;

    const UNDERLINE: EditorToolbarNodeManifest = {
        id:           'format:underline',
        group:        'format',
        priority:     30,
        icon:         'type-underline',
        label:        'editor.format.underline',
        actionType:   'tiptap.toggleMark',
        actionParams: { name: 'underline' },
        extensions:   ['underline'],
        stateKeys:    ['underline'],
        shortcut:     'Ctrl+U',
    };

    let warnings: string[];
    let originalResizeObserver: typeof ResizeObserver;

    beforeEach(() => {
        warnings = [];
        vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
            warnings.push(args.map(String).join(' '));
        });
        originalResizeObserver = window.ResizeObserver;
        window.ResizeObserver = class {
            observe(): void { /* nothing to fit in a spec */ }
            unobserve(): void { /* nothing observed */ }
            disconnect(): void { /* nothing observed */ }
        } as unknown as typeof ResizeObserver;
        TestBed.configureTestingModule({
            providers: [
                provideCoolmsEditor(),
                {
                    provide: EDITOR_MANIFEST_PROVIDER,
                    useValue: { getProfile: () => ({ contributors: [UNDERLINE], allowedWidgets: [] }) },
                },
            ],
        });
    });

    afterEach(() => {
        window.ResizeObserver = originalResizeObserver;
    });

    const tiptapOf = (fixture: ComponentFixture<CoolmsEditorComponent>): Editor | undefined =>
        (fixture.componentInstance as unknown as { tiptap: Editor | undefined }).tiptap;

    async function mount(preserve: boolean, readOnly = false, html = '<p>Hello</p>'): Promise<{ fixture: ComponentFixture<CoolmsEditorComponent>; editor: Editor }> {
        const fixture = TestBed.createComponent(CoolmsEditorComponent);
        fixture.componentRef.setInput('profile', 'mail');
        fixture.componentRef.setInput('preserveDocumentFormatting', preserve);
        fixture.componentRef.setInput('readOnly', readOnly);
        fixture.componentInstance.content.set(html);
        fixture.detectChanges();
        await fixture.whenStable();
        for (let i = 0; i < 50 && tiptapOf(fixture) === undefined; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
        }
        const editor = tiptapOf(fixture);
        expect(editor, 'the subject: a mounted editor').toBeDefined();

        return { fixture, editor: editor! };
    }

    it('a kept fragment loaded into the document editor keeps its id, on screen and in the HTML it writes back', async () => {
        const fixture = TestBed.createComponent(CoolmsEditorComponent);
        fixture.componentRef.setInput('profile', 'mail');
        fixture.componentRef.setInput('preserveDocumentFormatting', true);
        fixture.componentInstance.content.set('<p>Hi</p><div data-kept-fragment="k1" data-kind="chart" data-label="Chart: Sales" data-removable></div>');
        fixture.detectChanges();
        await fixture.whenStable();
        for (let i = 0; i < 50 && tiptapOf(fixture) === undefined; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
        }
        const editor = tiptapOf(fixture)!;
        expect(editor.getHTML()).toContain('data-kept-fragment="k1"');
        expect((fixture.nativeElement as HTMLElement).querySelector('.cms-kept[data-kept-fragment="k1"]')).not.toBeNull();
        editor.commands.insertContentAt(1, 'Oh, ');
        await fixture.whenStable();
        expect(fixture.componentInstance.content()).toContain('data-kept-fragment="k1"');
        expect(fixture.componentInstance.content()).toContain('data-label="Chart: Sales"');
    });

    it('the notes of a document show the numbers its host gives, and the host hears them', async () => {
        const { fixture, editor } = await mount(true);
        const heard: string[] = [];
        fixture.componentInstance.noteMarks.subscribe(marks => heard.push(marks.map(mark => mark.number).join(' ')));
        editor.commands.setContent('<p>a<sup data-footnote="4">4</sup>b<sup data-footnote="2">2</sup></p>');
        const drawn = (): (string | null)[] => [...(fixture.nativeElement as HTMLElement).querySelectorAll('sup')].map(mark => mark.getAttribute('data-note-number'));
        expect(drawn()).toEqual(['1', '2']);

        const saved = fixture.componentInstance.content();
        fixture.componentRef.setInput('noteNumbering', { document: { footnote: { format: 'upperRoman', start: 3 } } });
        fixture.detectChanges();
        expect(drawn()).toEqual(['III', 'IV']);
        expect(heard).toEqual(['1 2', 'III IV']);
        expect(fixture.componentInstance.content(), 'nothing of it is saved').toBe(saved);
        fixture.destroy();
    });

    it('several spaces in a row, between runs and at an end, and a tab stay in a document through an edit', async () => {
        const wide = ' '.repeat(44);
        const cell = '<table><tbody><tr><td><p>1  2\t3 </p></td></tr></tbody></table>';
        const { fixture, editor } = await mount(true, false, `<p>One${wide}<strong>  two</strong> </p>${cell}`);
        expect(editor.getText({ blockSeparator: '|' })).toBe(`One${wide}  two |1  2\t3 `);
        editor.commands.insertContentAt(1, 'x');
        await fixture.whenStable();
        const saved = new DOMParser().parseFromString(fixture.componentInstance.content(), 'text/html');
        expect([...saved.querySelectorAll('p')].map(p => p.textContent)).toEqual([`xOne${wide}  two `, '1  2\t3 ']);
        fixture.destroy();
    });

    it('line breaks between the tags of a document make no text and no paragraph of their own', async () => {
        const { fixture, editor } = await mount(true, false, '<p>One</p>\n  <p>two</p>\n');
        expect(editor.getHTML()).toBe('<p>One</p><p>two</p>');
        fixture.destroy();
    });

    it('a page is read as HTML reads it, several spaces as one', async () => {
        const { fixture, editor } = await mount(false, false, '<p>One    two</p>');
        expect(editor.getText()).toBe('One two');
        fixture.destroy();
    });

    it('a mark of a note is raised once, on a page whose stylesheet raises every sup too', async () => {
        const { fixture, editor } = await mount(true);
        editor.commands.setContent('<p>a<sup data-footnote="4">4</sup></p>');
        const page = document.createElement('style');
        page.textContent = 'sup { position: relative; top: -.5em; }';
        document.head.append(page);
        const { position, top } = getComputedStyle((fixture.nativeElement as HTMLElement).querySelector('sup')!);
        const moved = `${position} ${top}`;
        page.remove();
        expect(moved).toBe('relative 0px');
        fixture.destroy();
    });

    it('a page number is known to the document editor, and to no other', async () => {
        for (const preserve of [true, false]) {
            const { fixture, editor } = await mount(preserve);
            editor.commands.setContent('<p>Page <span data-page-field="PAGE">7</span></p>');
            expect(editor.getHTML()).toBe(preserve ? '<p>Page <span data-page-field="PAGE">7</span></p>' : '<p>Page 7</p>');
            fixture.destroy();
        }
    });

    const underlines = (editor: Editor): number =>
        editor.extensionManager.extensions.filter(unit => unit.name === 'underline').length;

    const duplicateWarnings = (): string[] => warnings.filter(w => w.includes('Duplicate extension'));

    it('resolves from the registry', () => {
        const units = TestBed.inject(EditorExtensionRegistry).resolve(['underline']);

        expect(units.map(unit => unit.name)).toEqual(['underline']);
        expect(warnings, 'no unknown-name warning').toEqual([]);
    });

    it('loads once when the document switch loads it too', async () => {
        const { fixture, editor } = await mount(true);

        expect(underlines(editor)).toBe(1);
        expect(duplicateWarnings(), 'TipTap saw one unit per name').toEqual([]);
        fixture.destroy();
    });

    it('keeps the profile\'s unit, not the always-on one of the same name', async () => {
        const registry = TestBed.inject(EditorExtensionRegistry);
        const resolve = registry.resolve.bind(registry);
        vi.spyOn(registry, 'resolve').mockImplementation((names: ReadonlyArray<string>): ReadonlyArray<Unit> =>
            resolve(names).map(unit => unit.name === 'underline'
                ? (unit as Mark).configure({ HTMLAttributes: { 'data-from': 'profile' } })
                : unit));
        const { fixture, editor } = await mount(true);
        editor.commands.setTextSelection({ from: 1, to: 6 });

        fixture.componentInstance.dispatch(UNDERLINE);

        expect(editor.getHTML()).toContain('<u data-from="profile">Hello</u>');
        fixture.destroy();
    });

    it('underlines on the toolbar action, with no document switch', async () => {
        const { fixture, editor } = await mount(false);
        expect(editor.getHTML(), 'before').not.toContain('<u>');
        editor.commands.setTextSelection({ from: 1, to: 6 });

        fixture.componentInstance.dispatch(UNDERLINE);

        expect(editor.getHTML()).toContain('<u>Hello</u>');
        fixture.destroy();
    });

    it('writes what a Word file says of a paragraph only where a document is edited: a page is refused with any of it', async () => {
        const formats = ['data-style="Body"', 'data-spacing="after:160"', 'data-indent="left:360"', 'data-tabs="left:720"', 'data-mark="sz:20"',
            'data-list-off=""', 'data-keep="0123456789ab"', 'dir="rtl"'];
        const brought = `<p ${formats.join(' ')}>one <span data-keep="0123456789ab">two</span></p><ul><li><p data-list="3" data-list-own="">three</p></li></ul>`;
        const written = async (preserve: boolean): Promise<string> => {
            const { fixture, editor } = await mount(preserve);
            editor.commands.setContent(brought);
            const html = editor.getHTML();
            fixture.destroy();

            return html;
        };

        expect(await written(false), 'a page, a template, mail').not.toMatch(/data-|dir=/);
        const document = await written(true);
        for (const format of [...formats, '<span data-keep="0123456789ab">two</span>', 'data-list="3"', 'data-list-own=""']) {
            expect(document, 'the control: a document keeps it').toContain(format);
        }
    });

    it('underlines on Ctrl+U, with no document switch', async () => {
        const { fixture, editor } = await mount(false);
        editor.commands.setTextSelection({ from: 1, to: 6 });

        const event = new KeyboardEvent('keydown', { key: 'u', code: 'KeyU', ctrlKey: true });
        const handled = editor.view.someProp('handleKeyDown', handler => handler(editor.view, event));

        expect(handled, 'a key handler took it').toBe(true);
        expect(editor.getHTML()).toContain('<u>Hello</u>');
        fixture.destroy();
    });

    it('shows the content read only: not editable, no toolbar, a body that takes no typing', async () => {
        const { fixture, editor } = await mount(false, true);
        const host = fixture.nativeElement as HTMLElement;

        expect(editor.isEditable).toBe(false);
        expect(host.classList).toContain('cms-editor--read-only');
        expect(getComputedStyle(host.querySelector('.cms-editor__toolbar')!).display).toBe('none');
        expect(host.querySelector('[contenteditable]')?.getAttribute('contenteditable')).toBe('false');
        fixture.destroy();
    });

    it('becomes editable when read only is lifted, without re-mounting or rewriting the content', async () => {
        const { fixture, editor } = await mount(false, true);
        const before = fixture.componentInstance.content();

        fixture.componentRef.setInput('readOnly', false);
        fixture.detectChanges();
        await fixture.whenStable();

        expect(tiptapOf(fixture), 'the same editor').toBe(editor);
        expect(editor.isEditable).toBe(true);
        expect(fixture.componentInstance.content()).toBe(before);
        expect((fixture.nativeElement as HTMLElement).classList).not.toContain('cms-editor--read-only');
        fixture.destroy();
    });

    it('read only turning on in the source view goes back to the visual view, read only, and the source text takes nothing', async () => {
        const { fixture } = await mount(false);
        const editor = fixture.componentInstance as unknown as { toggleSourceMode(): void; sourceMode(): boolean; onSourceInput(t: string): void };
        editor.toggleSourceMode();
        fixture.detectChanges();
        expect(editor.sourceMode(), 'the subject: the source view open').toBe(true);
        const before = fixture.componentInstance.content();

        fixture.componentRef.setInput('readOnly', true);
        fixture.detectChanges();
        editor.onSourceInput('<p>typed while read only</p>');
        for (let i = 0; i < 50 && tiptapOf(fixture) === undefined; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
        }

        expect(editor.sourceMode()).toBe(false);
        expect(fixture.componentInstance.content()).toBe(before);
        expect(tiptapOf(fixture)?.isEditable, 'mounted again, read only').toBe(false);
        fixture.destroy();
    });
});

/** One rule for where a link may lead (`linkMayLead`), asked wherever a link comes into the text. */
describe('a link in the text', () => {
    const REFUSED = [
        ['a script', 'javascript:alert(1)'],
        ['mixed case', 'JaVaScRiPt:alert(1)'],
        ['a script behind three slashes', 'javascript:///%0aalert(1)'],
        ['a script behind a port out of range', 'javascript://a:99999/%0aalert(1)'],
        ['the other script', 'vbscript:msgbox(1)'],
        ['data', 'data:text/html,x'],
        ['a file', 'file:///etc/hosts'],
        ['another program', 'ms-word:ofe|u|https://example.test/a.docx'],
        // The link extension takes these by itself.
        ['a file transfer', 'ftp://example.test/a'],
        ['a text message', 'sms:+15550100'],
    ];
    const ALLOWED = ['https://example.test/a', 'http://example.test/', 'mailto:a@example.test', 'tel:+15550100', '/about', 'about/team', '#hours'];
    let editor: Editor;
    /** The link as it comes from the registry; a stored template has it read as it stands. */
    let reading: typeof linkAsRead;

    beforeEach(() => {
        reading = (unit) => unit;
        TestBed.configureTestingModule({ providers: [provideCoolmsEditor()] });
    });
    afterEach(() => editor?.destroy());

    /** The link the editor itself is given, by its name in the registry. */
    async function open(html: string, ...more: (Mark | Node)[]): Promise<Editor> {
        await TestBed.inject(ApplicationInitStatus).donePromise;
        const link = TestBed.inject(EditorExtensionRegistry).resolve(['link']).map((unit) => reading(unit));
        editor = new Editor({ extensions: [Document, Paragraph, Text, ...more, ...link], content: html });
        return editor;
    }
    const linked = (address: string) => `<p><a href="${address}">x</a></p>`;
    const hrefs = () => [...new DOMParser().parseFromString(editor.getHTML(), 'text/html').querySelectorAll('a')].map((a) => a.getAttribute('href'));

    it.each(ALLOWED)('to %s is kept as it is written', async (address) => {
        await open(linked(address));
        expect(hrefs()).toEqual([address]);
    });

    it.each(REFUSED)('to %s is read as its words', async (_name, address) => {
        await open(linked(address));
        expect(editor.getHTML()).toBe('<p>x</p>');
    });

    it.each(REFUSED)('is not made by a command: %s', async (_name, address) => {
        await open('<p>words</p>');
        editor.commands.selectAll();
        expect(editor.commands.setLink({ href: address })).toBe(false);
        expect(editor.getHTML()).toBe('<p>words</p>');
    });

    describe('of a stored template', () => {
        beforeEach(() => {
            reading = linkAsRead;
        });

        it.each(ALLOWED)('to %s comes back as it was read', async (address) => {
            await open(linked(address));
            expect(editor.getHTML()).toBe(linked(address));
        });

        it.each(REFUSED)('is neither read nor made, and written without its address: %s', async (_name, address) => {
            await open(linked(address));
            expect(editor.getHTML(), 'read').toBe('<p>x</p>');
            editor.commands.selectAll();
            expect(editor.commands.setLink({ href: address }), 'made').toBe(false);
            expect(editor.getHTML()).toBe('<p>x</p>');
            // This one asks nobody, so what is written has to.
            editor.commands.setMark('link', { href: address });
            expect(hrefs(), 'written').toEqual(['']);
        });
    });

    const picture = '<img src="data:image/png;base64,iVBORw0KGgo=">';
    const aroundPicture = (): (string | null)[] => {
        const read = new DOMParser().parseFromString(editor.getHTML(), 'text/html');
        expect(read.querySelectorAll('img'), 'the picture stays').toHaveLength(1);

        return [...read.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    };

    it.each(ALLOWED)('to %s is kept around a picture', async (address) => {
        await open(`<p><a href="${address}">${picture}</a></p>`, DocumentImageNode);
        expect(aroundPicture()).toEqual([address]);
    });

    it.each(REFUSED)('is neither read nor made around a picture: %s', async (_name, address) => {
        await open(`<p><a href="${address}">${picture}</a></p>`, DocumentImageNode);
        expect(aroundPicture()).toEqual([]);
        expect(editor.chain().setNodeSelection(1).setLink({ href: address }).run()).toBe(false);
        expect(aroundPicture()).toEqual([]);
        expect(editor.chain().setNodeSelection(1).setLink({ href: 'https://example.test/a' }).run()).toBe(true);
        expect(aroundPicture()).toEqual(['https://example.test/a']);
    });

    const pasteOver = async (address: string): Promise<void> => {
        await open('<p>words</p>');
        editor.commands.selectAll();
        editor.view.pasteText(address);
    };

    it.each([
        'ftp://example.test/a', 'ftps://example.test/a', 'file:///etc/hosts', 'file://example.test/a',
        // Known to the link library by name, without the slashes.
        'file:etc/hosts', 'file:/etc/hosts', 'FILE:etc/hosts', 'file:8080/a', 'file:a@example.test',
    ])('is not made by %s pasted over words', async (address) => {
        await pasteOver(address);
        expect(editor.getHTML()).toBe(`<p>${address}</p>`);
    });

    it.each([
        ['https://example.test/a', 'https://example.test/a'],
        // Without a scheme it is known by its ending, and `.test` is none.
        ['example.com:8080/a', 'http://example.com:8080/a'],
        ['localhost:8080/a', 'http://localhost:8080/a'],
        ['mailto:a@example.com', 'mailto:a@example.com'],
    ])('is made by %s pasted over words, which stay', async (address, href) => {
        await pasteOver(address);
        expect(hrefs()).toEqual([href]);
        expect(editor.getText()).toBe('words');
    });

    describe('typed in the dialog', () => {
        function dialog(address: string): { host: HTMLElement; closed: ReturnType<typeof vi.fn>; press: () => void } {
            const closed = vi.fn();
            TestBed.configureTestingModule({ providers: [{ provide: DialogRef, useValue: { close: closed } }] });
            const fixture = TestBed.createComponent(EditorLinkDialogComponent);
            fixture.componentInstance.url.set(address);
            fixture.detectChanges();
            const host = fixture.nativeElement as HTMLElement;

            return { host, closed, press: () => host.querySelector('input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })) };
        }
        const apply = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('.cms-btn-primary')!;

        it.each(REFUSED)('%s is refused with its scheme named, by Apply and by Enter', (_name, address) => {
            const { host, closed, press } = dialog(address);
            expect(host.querySelector('[data-test=link-refused]')?.textContent).toBe(`Scheme "${address.split(':')[0].toLowerCase()}:" is not allowed`);
            expect(host.querySelector('input')!.getAttribute('aria-invalid')).toBe('true');
            expect(apply(host).disabled).toBe(true);
            press();
            expect(closed).not.toHaveBeenCalled();
        });

        it.each(ALLOWED)('%s is taken', (address) => {
            const { host, closed, press } = dialog(address);
            expect(host.querySelector('[data-test=link-refused]')).toBeNull();
            expect(apply(host).disabled).toBe(false);
            press();
            expect(closed).toHaveBeenCalledExactlyOnceWith(address);
        });
    });

    it('typed with nothing selected stands in the text as it was typed', async () => {
        // Where bold is known: without it the tag says nothing, and the address goes in as it is either way.
        await open('<p></p>', Bold);
        const address = 'https://example.test/?a=<b>1</b>&copy=2';
        const injector = { get: (token: unknown) => (token === Dialog ? { open: () => ({ closed: of(address) }) } : null) };
        await new EditorOpenLinkDialogHandler().execute({}, { editor, injector } as unknown as EditorActionContext);

        expect(editor.getText()).toBe(address);
        expect(hrefs()).toEqual([address]);
    });

    describe('and the next key after its window', () => {
        const DESKS = 'https://example.test/desks';
        const answered = (given: string | null, first: () => void = () => undefined): Promise<void> => {
            const injector = { get: (token: unknown) => (token === Dialog ? { open: () => { first(); return { closed: of(given) }; } } : null) };
            return new EditorOpenLinkDialogHandler().execute({}, { editor, injector } as unknown as EditorActionContext);
        };
        /** Types as a browser does: in place of what is selected, each sign offered to the units first. */
        const type = (text: string): void => {
            for (const sign of text) {
                const { view } = editor, { from, to } = view.state.selection;
                if (!view.someProp('handleTextInput', (handle) => handle(view, from, to, sign, () => view.state.tr.insertText(sign)))) view.dispatch(view.state.tr.insertText(sign));
            }
        };
        const shown = (): string => editor.getHTML().replace(/<a [^>]*href="([^"]*)"[^>]*>/g, '<a $1>');

        it.each([' now', ', on Thursday', 's'])('an address put in stays, and is followed by what is typed: "%s"', async (next) => {
            await open('<p></p>');
            await answered(DESKS);
            type(next);
            expect(shown()).toBe(`<p><a ${DESKS}>${DESKS}</a>${next}</p>`);
        });

        it.each([[2, 7], [7, 2]])('linked words stay, selected from %i to %i', async (from, to) => {
            await open('<p>a desks here</p>');
            editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from + 1, to + 1)));
            await answered(DESKS);
            type('!');
            expect(shown()).toBe(`<p>a <a ${DESKS}>desks</a>! here</p>`);
        });

        it('a link the caret stands in gets the new address, and its words stay', async () => {
            await open('<p>two <a href="https://example.test/old">desks</a> here</p>');
            editor.commands.setTextSelection(7);
            await answered(DESKS);
            type('!');
            expect(shown()).toBe(`<p>two <a ${DESKS}>desks</a>! here</p>`);
        });

        it('linked cells of a table stay, and the last goes on', async () => {
            await open('<table><tbody><tr><td><p>one</p></td><td><p>two</p></td></tr></tbody></table><p>end</p>', CmsTable, CmsTableRow, CmsTableHeader, CmsTableCell);
            const cells: number[] = [];
            editor.state.doc.descendants((node, at) => void (node.type.name === 'tableCell' && cells.push(at)));
            editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cells[0], cells[1])));
            await answered(DESKS);
            type('!');
            const read = new DOMParser().parseFromString(editor.getHTML(), 'text/html');
            expect([...read.querySelectorAll('td')].map((cell) => cell.textContent)).toEqual(['one', 'two!']);
            expect([...read.querySelectorAll('td a')].map((a) => a.textContent)).toEqual(['one', 'two']);
        });

        it('a linked picture stays selected', async () => {
            await open(`<p>${picture}</p>`, DocumentImageNode);
            editor.commands.setNodeSelection(1);
            await answered(DESKS);
            expect(aroundPicture()).toEqual([DESKS]);
            expect([editor.state.selection.from, editor.state.selection.to]).toEqual([1, 2]);
        });

        it.each([DESKS, null])('nothing happens when the text is gone by then: %s', async (given) => {
            await open('<p>words</p>');
            await expect(answered(given, () => editor.destroy())).resolves.toBeUndefined();
        });

        it('closed without an answer the text has the keys again, and is as it was', async () => {
            await open('<p>words</p>');
            const { dom } = editor.view, other = document.createElement('input');
            document.body.append(dom, other);
            onTestFinished(() => { other.remove(); dom.remove(); });
            await answered(null, () => other.focus());
            await vi.waitFor(() => expect(document.activeElement).toBe(dom));
            expect(editor.getHTML()).toBe('<p>words</p>');
        });

        it.each([['the registry', (unit: Parameters<typeof linkAsRead>[0]) => unit], ['a stored template', linkAsRead]])('typed at the end of a link is no part of it: %s', async (_name, read) => {
            reading = read as typeof linkAsRead;
            await open(`<p><a href="${DESKS}">desks</a></p>`);
            editor.commands.setTextSelection(6);
            type('!');
            expect(shown()).toBe(`<p><a ${DESKS}>desks</a>!</p>`);
        });
    });
});

/** A stored template is written over its file: what a save would take out of it is found before anybody can write. */
describe('a text the editor cannot give back whole', () => {
    it.each([
        ['the same text', '<p>One</p>', '<p>One</p>'],
        ['attributes in another order', '<p><a href="/x" title="X">One</a></p>', '<p><a title="X" href="/x">One</a></p>'],
        ['white space between and inside blocks', '<ul>\n  <li>One\n two</li>\n</ul>', '<ul><li><p>One two</p></li></ul>'],
        ['an entity written as its letter', '<p>a&nbsp;&mdash; &#8364; &amp; b</p>', '<p>a\u00a0\u2014 \u20ac &amp; b</p>'],
        ['b and i, and one mark inside the other', '<p><b>a <i>b</i></b><del>c</del></p>', '<p><strong>a </strong><em><strong>b</strong></em><s>c</s></p>'],
        ['an empty paragraph', '<p>One</p><p></p><p><br></p>', '<p>One</p>'],
        ['a line break at the end of a block', '<p>One<br></p>', '<p>One</p>'],
        ['the first words of an item and of a cell in a paragraph of their own', '<ul><li>One<ul><li>Two</li></ul></li></ul><table><tr><th>Three</th></tr></table>', '<ul><li><p>One</p><ul><li><p>Two</p></li></ul></li></ul><table><tbody><tr><th><p>Three</p></th></tr></tbody></table>'],
        ['the columns and the width the editor gives a table', '<table><tr><td>One</td></tr></table>', '<table data-border-color="" style="min-width: 25px;"><colgroup><col style="min-width: 25px;"></colgroup><tbody><tr><td><p>One</p></td></tr></tbody></table>'],
        ['a link the editor takes apart', '<p><a href="/x">One<b>two</b></a></p>', '<p><a href="/x">One</a><strong><a href="/x">two</a></strong></p>'],
        ['a table with one body, named or not', '<table><thead><tr><th>One</th></tr></thead><tr><td>Two</td></tr></table>', '<table><thead><tr><th>One</th></tr></thead><tbody><tr><td>Two</td></tr></tbody></table>'],
        ['line ends of another system', '<p>One</p>\r\n<pre><code>a\r\n  b</code></pre>', '<p>One</p><pre><code>a\n  b</code></pre>'],
        ['a style in other writing', '<p style="text-align:CENTER; color:#ff0000">One</p>', '<p style="color: rgb(255, 0, 0); text-align: center;">One</p>'],
        ['the body of a table, and a cell over one column', '<table><tr><td colspan="1">One</td></tr></table>', '<table><tbody><tr><td><p>One</p></td></tr></tbody></table>'],
        ['a widget with its words in another order', '{widget:media:42 size="s" align="left"}', '<p>{widget:media:42 align="left" size="s"}</p>'],
        ['a mark of a template', '<p>Dear {var:name escape}, a &lt; b</p>', '<p>Dear {var:name escape}, a &lt; b</p>'],
        ['a mark in other white space, its signs as they were', '<p>{var:a\n  default:`b &amp; c`}{if:a &gt; 1}</p>', '<p>{var:a default:`b &amp; c`}{if:a &gt; 1}</p>'],
        ['a brace and a backtick shown, each entity in another writing', '<p title="&lcub;a&rcub;">&lbrace;a&rbrace; &#x7B;&#0125; &grave;</p>', '<p title="&#123;a&#125;">&#123;a&#125; &#123;&#125; &#96;</p>'],
        ['a sign written by its number', '<p>&#128512; One</p>', '<p>\u{1F600} One</p>'],
        ['the first and the last line end of a program', '<pre><code>\na\n b\n</code></pre>', '<pre><code>a\n b</code></pre>'],
        ['a link around a picture and a widget', '<p><a href="/x"><img src="/a.png"> {widget:media:42}</a></p>', '<p><a href="/x"><img src="/a.png"></a> <a href="/x">{widget:media:42}</a></p>'],
        ['nothing at all', ' ', '<p></p>'],
    ])('says of %s that nothing went', (_name, before, after) => {
        expect(leftOut(before, after)).toEqual([]);
    });

    it.each([
        ['an element', '<section><p>One</p></section>', '<p>One</p>', ['<section>']],
        ['one class of two', '<p class="lead big">One</p>', '<p class="big">One</p>', ['class lead']],
        ['one declaration of a style', '<p style="color: red; text-align: center">One</p>', '<p style="text-align: center">One</p>', ['style color: red']],
        ['a picture', '<p>One</p><img src="/a.png" alt="A">', '<p>One</p>', ['<img>', 'src /a.png', 'alt A']],
        ['a script, its words unread', '<p>One</p><script>if (a < b) { c(); }</script>', '<p>One</p>', ['<script>']],
        ['a comment', '<!-- keep --><p>One</p>', '<p>One</p>', ['<!-- -->']],
        ['an icon, which has no text', '<p><i class="bi bi-star"></i> One</p>', '<p>One</p>', ['<em>', 'class bi', 'class bi-star']],
        ['a class of words in a line', '<p>One <span class="hot">two</span></p>', '<p>One two</p>', ['<span>', 'class hot']],
        ['one of three marks of a template', '<p>{var:a} {var:a} {var:a}</p>', '<p>{var:a} {var:a}</p>', ['{var:a}']],
        ['two of a kind, counted', '<div><div><p>One</p></div></div>', '<p>One</p>', ['<div> 2 times']],
        ['a widget', '<p>One</p>{widget:media:42}', '<p>One</p>', ['{widget:media:42}']],
        ['a mark that no longer holds all of its words', '<p><em>a <code>b</code></em></p>', '<p><em>a </em><code>b</code></p>', ['<em>']],
        ['a link around a picture', '<p><a href="/x"><img src="/a.png"></a></p>', '<p><img src="/a.png"></p>', ['<a>', 'href /x']],
        ['a link around a widget', '<p><a href="/x">{widget:media:42}</a></p>', '<p>{widget:media:42}</p>', ['<a>', 'href /x']],
        ['a link around an icon', '<p><a href="/x"><i class="bi"></i></a></p>', '<p><i class="bi"></i></p>', ['<a>', 'href /x']],
        ['a link around a block without words', '<a href="/x"><div class="card"></div></a>', '<div class="card"></div>', ['<a>', 'href /x']],
        ['a word', '<p>One two</p>', '<p>One</p>', ['some of its words']],
        ['the lines of a program', '<pre><code>a\nb</code></pre>', '<pre><code>a b</code></pre>', ['some of its lines']],
        ['a line break between words', '<p>One<br>two</p>', '<p>One two</p>', ['<br>']],
        ...['&#123;', '&#0123;', '&#x7b;', '&#X7B;', '&lcub;', '&lbrace;'].map((brace): [string, string, string, string[]] =>
            [`a brace shown as ${brace} that would begin a mark`, `<p>Write ${brace}css}</p>`, '<p>Write {css}</p>', ['&#123;']]),
        ...['&#125;', '&#x7D;', '&rcub;', '&rbrace;'].map((brace): [string, string, string, string[]] =>
            [`a brace shown as ${brace} that would end a mark`, `<p>{var:a${brace}</p>`, '<p>{var:a}</p>', ['&#125;']]),
        ...['&#96;', '&#x60;', '&grave;'].map((tick): [string, string, string, string[]] =>
            [`a backtick shown as ${tick}`, `<p>${tick}a${tick}</p>`, '<p>`a`</p>', ['&#96; 2 times']]),
        ['a mark shown in a program', '<pre><code>a\n&#123;include:`b`}</code></pre>', '<pre><code>a\n{include:`b`}</code></pre>', ['&#123;']],
        ['a mark shown in an attribute', '<p title="&#123;css}">One</p>', '<p title="{css}">One</p>', ['title &#123;css}']],
        ['a mark shown with two braces', '<p>{{var:a}}</p>', '<p>{var:a}</p>', ['{{', '}}']],
        ['a mark in a brace that two braces would show', '<p>{<span>{var:a}</span>}</p>', '<p>{{var:a}}</p>', ['{var:a}', '<span>']],
        ['a style of a template', '{css}\n.a { top: 0; }\n{endcss}\n<p>One</p>', '<p>{css} .a { top: 0; } {endcss}</p><p>One</p>', ['{css}']],
        ['a program of a template', '<p>{js}a > b{endjs}</p>', '<p>{js}a &gt; b{endjs}</p>', ['{js}']],
        ['a comment of a template that names a style', '<p>{comment}\n {css} & {endcomment}One</p>', '<p>{comment}\n {css} &amp; {endcomment}One</p>', ['{comment}']],
        ['a mark with braces in a quoted text', '<p>{var:a default:`{b} > c`}</p>', '<p>{var:a default:`{b} &gt; c`}</p>', ['{var:a default:`{b} > c`}']],
        ['a mark with an element in a quoted text', '<p>{var:a default:`<b>x</b> > c`}</p>', '<p>{var:a default:`<strong>x</strong> &gt; c`}</p>', ['{var:a default:`<b>x</b> > c`}']],
        ['a widget with a lone sign in a quoted text', '<p>{widget:link:url label=`a > b`}</p>', '<p>{widget:link:url label=`a &gt; b`}</p>', ['label=`a > b`']],
        ['a mark in a class whose sign comes back as an entity', '<p class="a {if:b > 1}c{endif}">One</p>', '<p class="a {if:b &gt; 1}c{endif}">One</p>', ['class >']],
        ['a mark that would only be shown', '<p>{css}</p>', '<p>&#123;css}</p>', ['{css}']],
        ['a mark whose signs come back as entities', '<p>{if:a > 1}One{endif}</p>', '<p>{if:a &gt; 1}One{endif}</p>', ['{if:a > 1}']],
        ['a mark whose space comes back as a no-break space', '<p>{var:a escape}</p>', '<p>{var:a\u00a0escape}</p>', ['{var:a escape}']],
        ['a mark whose entity comes back as its sign', '<p>{var:a default:`b &quot;c&quot;`}</p>', '<p>{var:a default:`b "c"`}</p>', ['{var:a default:`b &quot;c&quot;`}']],
        ['a mark in an attribute whose sign comes back as an entity', '<a href="{var:a default:`/?b&c`}">One</a>', '<a href="{var:a default:`/?b&amp;c`}">One</a>', ['href {var:a default:`/?b&c`}']],
        ['a widget whose sign comes back as an entity', '{widget:link:url label=`a&b`}', '{widget:link:url label=`a&amp;b`}', ['label=`a&b`']],
        ['a mark that left its table', '<table>{for:a}<tr><td>One</td></tr>{/for}</table>', '<p>{for:a}{/for}</p><table><tr><td>One</td></tr></table>', ['the way it is written']],
        ['two marks that changed places', '<p>{var:a} {var:b}</p>', '<p>{var:b} {var:a}</p>', ['the order of its parts']],
        ['a space between two words', '<p><b>One</b> <i>two</i></p>', '<p><strong>One</strong><em>two</em></p>', ['the way it is written']],
        ['a space beside a comment', '<p>One <!-- x -->two</p>', '<p>One<!-- x -->two</p>', ['the way it is written']],
        ['two keys side by side', '<p><code>Ctrl</code><code>C</code></p>', '<p><code>CtrlC</code></p>', ['the way it is written']],
        ['two badges side by side', '<p><span class="x">A</span><span class="x">B</span></p>', '<p><span class="x">AB</span></p>', ['the way it is written']],
        ['a class of a line break', '<p>One<br class="x">two</p>', '<p>One<br>two</p>', ['class x']],
        ['a class of a line break at the end', '<p>One<br class="x"></p>', '<p>One</p>', ['<br>', 'class x']],
        ['a class of an empty paragraph', '<p class="x"><h2>One</h2>', '<h2>One</h2>', ['<p>', 'class x']],
        ['the second body of a table', '<table><tbody><tr><td>One</td></tr></tbody><tbody><tr><td>Two</td></tr></tbody></table>', '<table><tbody><tr><td>One</td></tr><tr><td>Two</td></tr></tbody></table>', ['<tbody>']],
        ['a width a column did not have', '<table><tr><td>One</td></tr></table>', '<table><colgroup><col style="width: 200px;"></colgroup><tbody><tr><td>One</td></tr></tbody></table>', ['the way it is written']],
        ['a widget in an attribute whose sign comes back as an entity', '<p title="{widget:link:url label=`a & b`}">One</p>', '<p title="{widget:link:url label=`a &amp; b`}">One</p>', ['title {widget:link:url label=`a & b`}']],
        ['a no-break space', '<p>One&nbsp;two</p>', '<p>One two</p>', ['some of its words']],
        ['the end of a paragraph', '<p>One</p>two', '<p>Onetwo</p>', ['the order of its parts']],
        ['a text that stood in no paragraph', '{include:head}', '<p>{include:head}</p>', ['the way it is written']],
        ['a paragraph in a part that stood without one', '<section>One</section>', '<section><p>One</p></section>', ['the way it is written']],
        ['a class on the paragraph around an item', '<ul><li>One</li></ul>', '<ul><li><p class="x">One</p></li></ul>', ['the way it is written']],
        ['an element around words that says nothing of them', '<p>One <span>two</span></p>', '<p>One two</p>', ['<span>']],
        ['a place that is only drawn on', '<p><i></i>One<span></span></p>', '<p>One</p>', ['<em>', '<span>']],
        ['a window a link did not name', '<p><a href="/x">One</a></p>', '<p><a target="_blank" href="/x">One</a></p>', ['the way it is written']],
        ['what a link is to the page, said by nobody', '<p><a href="/x">One</a></p>', '<p><a rel="nofollow" href="/x">One</a></p>', ['the way it is written']],
        ['a title a link did not have', '<p><a href="/x">One</a></p>', '<p><a href="/x" title="X">One</a></p>', ['the way it is written']],
        ['a width a table did not have', '<table><tr><td>One</td></tr></table>', '<table style="width: 100%"><tbody><tr><td>One</td></tr></tbody></table>', ['the way it is written']],
        ['a class that was not there', '<p>One</p>', '<p class="x">One</p>', ['the way it is written']],
        ['an element that was not there', '<p>One</p>', '<div><p>One</p></div>', ['the way it is written']],
        ['a part at the end that was not there', '<p>One</p>', '<p>One</p><hr>', ['the way it is written']],
        ['how far a line of a program stands in', '<pre><code>  a\n    b</code></pre>', '<pre><code>  a\n  b</code></pre>', ['the way it is written']],
        ['a declaration no browser knows', '<p style="color: red; mso-a: b">One</p>', '<p style="color: red">One</p>', ['style mso-a: b']],
        ['a declaration that outweighs the others', '<p style="color: red !important">One</p>', '<p style="color: red">One</p>', ['style color: red !important']],
        ['the spaces in what an attribute says', '<p title="One  two">Three</p>', '<p title="One two">Three</p>', ['title One  two']],
    ])('names %s', (_name, before, after, gone) => {
        expect(leftOut(before, after)).toEqual(gone);
    });

    const button = (id: string, actionType: string, extensions: string[]): EditorToolbarNodeManifest => ({
        id, group: id.split(':')[0], priority: 10, icon: 'bi-type', label: id, actionType, actionParams: {}, extensions, stateKeys: [],
    });
    const BOLD = button('format:bold', 'tiptap.toggleMark', ['bold']), SOURCE = button('meta:source', 'editor.toggleSourceMode', []);
    const plain = { toEditor: (stored: string): string => stored, toStorage: (html: string): string => html };

    async function open(html: string, given: { nodes?: EditorToolbarNodeManifest[]; inputs?: Record<string, unknown>; own?: Extension } = {}): Promise<{
        fixture: ComponentFixture<CoolmsEditorComponent>; root: HTMLElement; editable: () => string | null | undefined; settle: () => Promise<void>;
    }> {
        TestBed.configureTestingModule({
            providers: [provideCoolmsEditor(), { provide: EDITOR_MANIFEST_PROVIDER, useValue: { getProfile: () => given.nodes === undefined ? { contributors: [BOLD, SOURCE], allowedWidgets: ['*'] } : { contributors: given.nodes, allowedWidgets: ['*'] } } }],
        });
        const { own } = given;
        if (own !== undefined) TestBed.inject(EditorExtensionRegistry).register(own.name, () => own);
        const fixture = TestBed.createComponent(CoolmsEditorComponent), root = fixture.nativeElement as HTMLElement;
        document.body.appendChild(root);
        onTestFinished(() => { fixture.destroy(); root.remove(); });
        for (const [name, value] of Object.entries({ profile: 'page', contentAdapter: plain, ...given.inputs })) fixture.componentRef.setInput(name, value);
        fixture.componentInstance.content.set(html);
        const settle = async (): Promise<void> => {
            for (let i = 0; i < 6; i++) {
                fixture.detectChanges();
                await new Promise((resolve) => setTimeout(resolve, 0));
            }
            await fixture.whenStable();
            fixture.detectChanges();
        };
        await settle();

        return { fixture, root, settle, editable: () => root.querySelector('.ProseMirror')?.getAttribute('contenteditable') };
    }
    const line = (root: HTMLElement): HTMLElement | null => root.querySelector('[data-test="cms-editor-held"]');

    it('opens a template it can give back for writing, and says nothing', async () => {
        const { root, editable } = await open('<p>Dear <b>{var:name}</b></p>\n<p>One</p>');
        expect(editable()).toBe('true');
        expect(line(root)).toBeNull();
    });

    /** The editor of an open text, to change it as a press of a tool does. */
    const editorOf = (fixture: ComponentFixture<CoolmsEditorComponent>): Editor => (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;

    it('keeps what a link says of its window and gives a new one what the editor gives, in a template', async () => {
        const stored = '<p><a href="/x">One</a> <a target="_self" rel="author" href="/y">two</a> three</p>';
        const { fixture, editable } = await open(stored, { nodes: [button('link:set', 'own.none', ['link'])] });
        expect(editable()).toBe('true');
        const editor = editorOf(fixture), end = editor.state.doc.content.size - 1;
        editor.chain().setTextSelection({ from: end - 5, to: end }).setLink({ href: '/z' }).run();
        expect(fixture.componentInstance.content()).toBe(stored.replace('three', '<a target="_blank" rel="noopener noreferrer nofollow" href="/z">three</a>'));
        editor.chain().setTextSelection(2).extendMarkRange('link').setLink({ href: '/w' }).run();
        expect(fixture.componentInstance.content(), 'another address, and still no window').toContain('<p><a href="/w">One</a>');
    });

    it('gives every link of a message what the editor gives', async () => {
        const { fixture } = await open('<p><a href="/x">One</a> two</p>', { nodes: [button('link:set', 'own.none', ['link'])], inputs: { contentAdapter: null } });
        const editor = editorOf(fixture);
        editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' more');
        expect(fixture.componentInstance.content()).toContain('<a target="_blank" rel="noopener noreferrer nofollow" href="/x">One</a>');
    });

    it('opens a template it would harm for reading only, names what would go, and leaves the text as it was', async () => {
        const text = '<section class="lead"><p>One</p></section>';
        const { fixture, root, editable } = await open(text);
        expect(editable()).toBe('false');
        expect(line(root)?.textContent).toContain('so it is open for reading only. It would lose <section>, class lead.');
        expect(getComputedStyle(root.querySelector('.cms-editor__toolbar')!).display, 'no tool can change it').toBe('none');
        expect(fixture.componentInstance.content()).toBe(text);
    });

    it.each([
        ['a mark that is only shown', '<p>Write &#123;css} here.</p>', 'It would lose &#123;.'],
        ['a mark with a sign that HTML writes another way', '<p>{if:count > 1}One{endif}</p>', 'It would lose {if:count > 1}.'],
        ['a mark with a no-break space', '<p>Dear {var:name\u00a0escape}</p>', 'It would lose {var:name\u00a0escape}.'],
    ])('opens a text with %s for reading only, and leaves it as it was', async (_name, text, said) => {
        const { fixture, root, editable } = await open(text);
        expect(editable()).toBe('false');
        expect(line(root)?.textContent).toContain(said);
        expect(fixture.componentInstance.content()).toBe(text);
    });

    it('lets no part of the editor change a text before it is known what a save would write', async () => {
        const text = '<section><p>One</p></section>';
        let tried = 0;
        // It changes the text at once, while the editor is still being made.
        const own = Extension.create({
            name: 'atOnce',
            addProseMirrorPlugins: () => [new Plugin({
                view: (view) => {
                    tried++;
                    view.dispatch(view.state.tr.insertText('Own ', 1));

                    return {};
                },
            })],
        });
        const nodes = [BOLD, SOURCE, button('own:at-once', 'own.none', ['atOnce'])];
        const held = await open(text, { nodes, own });
        expect(tried).toBe(1);
        expect(held.fixture.componentInstance.content(), 'the text that goes to a save').toBe(text);
        expect(held.root.querySelector('.ProseMirror')?.textContent).toBe('One');
        expect(held.editable()).toBe('false');
        TestBed.resetTestingModule();
        const free = await open(text, { nodes, own, inputs: { holdsBackLosses: false } });
        expect(free.fixture.componentInstance.content(), 'where nothing is compared the change is made').toBe('<p>Own One</p>');
    });

    it('lets its source be written, as it is stored, and opens the page for writing once nothing would go', async () => {
        const text = '<section><p>One</p></section>';
        const { fixture, root, editable, settle } = await open(text);
        root.querySelector<HTMLElement>('[data-test="cms-editor-held-source"]')!.click();
        await settle();
        const source = root.querySelector<HTMLTextAreaElement>('.cms-editor__source')!;
        expect(source.value).toBe(text);
        expect(source.readOnly).toBe(false);
        expect(line(root), 'the source keeps all').toBeNull();
        source.value = '<p>Two</p>';
        source.dispatchEvent(new Event('input'));
        await settle();
        [...root.querySelectorAll<HTMLElement>('.cms-editor__toolbar button')].find((one) => one.getAttribute('aria-label')?.includes('ource'))!.click();
        await settle();
        expect(editable()).toBe('true');
        expect(fixture.componentInstance.content()).toBe('<p>Two</p>');
    });

    it('lets nothing in the page change a text that is held back, not even a control that still answers', async () => {
        const text = '<section><pre><code class="language-php">$a = 1;</code></pre><div class="callout callout-note" data-callout="note"><p>Two</p></div></section>';
        const nodes = [button('all:all', 'x', ['codeBlock', 'callout']), SOURCE];
        const { fixture, root, editable, settle } = await open(text, { nodes });
        expect(editable()).toBe('false');
        const [code, kind] = ['.ProseMirror pre', '.callout__body'].map((one) => root.querySelector(one)!.parentElement!.querySelector('select')!);
        for (const [select, value] of [[code, 'javascript'], [kind, 'warning']] as const) {
            const was = select.value;
            expect([...select.options].map((one) => one.value), 'a kind it knows').toContain(value);
            select.value = value;
            select.dispatchEvent(new Event('change'));
            await settle();
            expect(fixture.componentInstance.content(), 'what a save writes').toBe(text);
            expect(select.value, 'what the page shows').toBe(was);
        }
    });

    it('lets the same controls work in a text it can give back', async () => {
        const nodes = [button('all:all', 'x', ['codeBlock', 'callout']), SOURCE];
        const { fixture, root, editable, settle } = await open('<pre><code class="language-php">$a = 1;</code></pre>', { nodes });
        expect(editable()).toBe('true');
        const select = root.querySelector('.ProseMirror pre')!.parentElement!.querySelector('select')!;
        select.value = 'javascript';
        select.dispatchEvent(new Event('change'));
        await settle();
        expect(fixture.componentInstance.content()).toContain('language-javascript');
        expect(select.value).toBe('javascript');
    });

    it('stays closed when what a save would write cannot be found out', async () => {
        const told = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        onTestFinished(() => told.mockRestore());
        const contentAdapter = { ...plain, toStorage: (): string => { throw new Error('no'); } };
        const { fixture, root, editable } = await open('<p>One</p>', { inputs: { contentAdapter } });
        expect(editable()).toBe('false');
        expect(line(root)?.querySelector('span')?.textContent).toBe('What a save would keep of this text could not be found out, so it is open for reading only.');
        expect(fixture.componentInstance.content()).toBe('<p>One</p>');
        expect(told).toHaveBeenCalledOnce();
    });

    /** An adapter that has to ask for something first: a text is given to the editor when the test says so. */
    function slow(): { contentAdapter: { toEditor: (stored: string) => string | Promise<string>; toStorage: (html: string) => string }; waits: Map<string, () => void> } {
        const waits = new Map<string, () => void>();

        return { waits, contentAdapter: { ...plain, toEditor: (stored) => stored.includes('slow') ? new Promise((resolve) => waits.set(stored, () => resolve(stored))) : stored } };
    }

    it('never writes the text before into the source of the one that is still coming', async () => {
        const { waits, contentAdapter } = slow();
        const { fixture, root, settle } = await open('<p>English</p>', { inputs: { contentAdapter, mountKey: 'en' } });
        const editor = fixture.componentInstance, next = '<p>slow French</p>';
        editor.content.set(next);
        fixture.componentRef.setInput('mountKey', 'fr');
        await settle();
        expect([...waits.keys()], 'it is still being asked for').toEqual([next]);
        [...root.querySelectorAll<HTMLElement>('.cms-editor__toolbar button')].find((one) => one.getAttribute('aria-label')?.includes('ource'))!.click();
        await settle();
        expect(root.querySelector<HTMLTextAreaElement>('.cms-editor__source')?.value).toBe(next);
        waits.get(next)!();
        await settle();
        expect(editor.content(), 'and nothing comes over it later').toBe(next);
        expect(root.querySelector('.ProseMirror')).toBeNull();
    });

    it('shows the text that was asked for last, whichever comes last', async () => {
        const { waits, contentAdapter } = slow();
        const { fixture, root, settle, editable } = await open('<p>English</p>', { inputs: { contentAdapter, mountKey: 'en' } });
        const [first, last] = ['<section><p>slow French</p></section>', '<p>slow German</p>'];
        for (const [key, text] of [['fr', first], ['de', last]]) {
            fixture.componentInstance.content.set(text);
            fixture.componentRef.setInput('mountKey', key);
            await settle();
        }
        waits.get(last)!();
        await settle();
        waits.get(first)!();
        await settle();
        expect([...root.querySelectorAll('.ProseMirror')].map((one) => one.textContent)).toEqual(['slow German']);
        expect(editable(), 'the answer about the other text is not taken for this one').toBe('true');
        expect(line(root)).toBeNull();
        expect(fixture.componentInstance.content()).toBe(last);
    });

    it('holds a template back when its profile was not given, and offers no source then', async () => {
        const { root, editable } = await open('<p>One <strong>two</strong></p>', { nodes: [] });
        expect(editable()).toBe('false');
        expect(line(root)?.textContent).toContain('<strong>');
        expect(root.querySelector('[data-test="cms-editor-held-source"]')).toBeNull();
    });

    it('holds back neither a message nor what its host says it may lose, and what its host asks it to', async () => {
        const text = '<section><p>One</p></section>';
        expect((await open(text, { inputs: { contentAdapter: null } })).editable(), 'a message').toBe('true');
        TestBed.resetTestingModule();
        expect((await open(text, { inputs: { holdsBackLosses: false } })).editable(), 'told not to').toBe('true');
        TestBed.resetTestingModule();
        expect((await open(text, { inputs: { contentAdapter: null, holdsBackLosses: true } })).editable(), 'told to').toBe('false');
    });
});

const BOLD_TOOL: EditorToolbarNodeManifest = {
    id: 'format:bold', group: 'format', priority: 10, icon: 'bi-type-bold', label: 'Bold', actionType: 'tiptap.toggleMark',
    actionParams: { mark: 'bold' }, extensions: ['bold'], stateKeys: ['bold'],
};

/** The host's own: an arrow for the two signs it is typed with. */
const ARROWS = Extension.create({
    name: 'arrows',
    addInputRules: () => [new InputRule({ find: /->$/, handler: ({ state, range }) => void state.tr.insertText('\u2192', range.from, range.to) })],
});

/** What typing turns into formatting: each unit's own rules, or those of the one unit the host gives, alone. */
describe('the typing rules of the editor', () => {
    beforeEach(() => TestBed.configureTestingModule({
        providers: [
            provideHttpClient(), provideHttpClientTesting(), provideCoolmsEditor(),
            { provide: EDITOR_MANIFEST_PROVIDER, useValue: { getProfile: () => ({ contributors: [BOLD_TOOL], allowedWidgets: [] }) } },
        ],
    }));

    async function typed(text: string, rules: Extension | null): Promise<string> {
        const fixture = TestBed.createComponent(CoolmsEditorComponent);
        fixture.componentRef.setInput('profile', 'chat');
        fixture.componentRef.setInput('typingRules', rules);
        fixture.detectChanges();
        const written = (): (HTMLElement & { editor: Editor }) | null => (fixture.nativeElement as HTMLElement).querySelector('.ProseMirror');
        await vi.waitFor(() => expect(written()).not.toBeNull());
        const { view } = written()!.editor;
        // As a browser types: each sign is offered to the rules first, and put in where none takes it.
        for (const sign of text) {
            const { from, to } = view.state.selection;
            const put = () => view.state.tr.insertText(sign, from, to);
            if (!view.someProp('handleTextInput', (handle) => handle(view, from, to, sign, put))) view.dispatch(put());
        }
        return fixture.componentInstance.content();
    }

    it('leaves each unit its own when the host gives none', async () => {
        expect(await typed('**come** -> now', null)).toBe('<p><strong>come</strong> -&gt; now</p>');
    });

    it('runs the rules of the unit the host gives, and no other', async () => {
        expect(await typed('**come** -> now', ARROWS)).toBe('<p>**come** \u2192 now</p>');
    });
});
