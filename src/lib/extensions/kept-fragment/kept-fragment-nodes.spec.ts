import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import History from '@tiptap/extension-history';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { KEPT_REMOVE_EVENT, KeptFragmentGuard, KeptFragmentInlineNode, KeptFragmentNode, keptIdsOf, type KeptRemoveRequest } from './kept-fragment-nodes';

/**
 * What the editor does not understand is kept as a locked chip. The server keeps the fragment and
 * refuses an id it does not know or one used twice; so no edit may lose, copy or invent one, and one leaves only by
 * `removeKeptFragment`, after the person was asked.
 */
describe('Kept fragments -- locked, never lost', () => {
    const html = '<p>Before</p>'
        + '<div data-kept-fragment="f1" data-kind="chart" data-label="Chart: Sales" data-removable></div>'
        + '<p>Text <span data-kept-fragment="f2" data-kind="field" data-label="Field: PAGE"></span> after</p>';
    let editor: Editor;
    let host: HTMLElement;

    beforeEach(() => {
        host = document.createElement('div');
        document.body.appendChild(host);
        editor = new Editor({
            element: host,
            extensions: [Document, Paragraph, Text, History, KeptFragmentNode, KeptFragmentInlineNode, KeptFragmentGuard],
            content: html,
        });
    });
    afterEach(() => {
        editor.destroy();
        host.remove();
    });

    it('reads and writes the server\'s HTML unchanged, block and inline', () => {
        expect(keptIdsOf(editor.state.doc)).toEqual(['f1', 'f2']);
        const out = editor.getHTML();
        expect(out).toContain('<div data-kept-fragment="f1" data-kind="chart" data-label="Chart: Sales" data-removable="">');
        expect(out).toContain('<span data-kept-fragment="f2" data-kind="field" data-label="Field: PAGE">');
        expect(out).not.toContain('data-label="Field: PAGE" data-removable');
    });

    it('shows a chip naming what it is, with Remove only where it may be removed', () => {
        const chips = host.querySelectorAll('.cms-kept');
        expect(chips.length).toBe(2);
        expect(chips[0].textContent).toContain('Chart: Sales');
        expect(chips[0].querySelector('.cms-kept__remove')).not.toBeNull();
        expect(chips[1].querySelector('.cms-kept__remove')).toBeNull();
        expect(chips[0].getAttribute('contenteditable')).toBe('false');
    });

    it('an endnote is the raised mark it is, not a chip, and is as locked as one', () => {
        const other = new Editor({
            element: host,
            extensions: [Document, Paragraph, Text, KeptFragmentNode, KeptFragmentInlineNode, KeptFragmentGuard],
            content: '<p>Text<span data-kept-fragment="e1" data-kind="endnote" data-label="Endnote" data-removable></span></p>'
                + '<div data-kept-fragment="e2" data-kind="endnote" data-label="Endnote"></div>',
        });
        const mark = host.querySelector<HTMLElement>('.cms-kept-note[data-kept-fragment="e1"]')!;
        expect(mark.classList.contains('cms-kept')).toBe(false);
        expect(mark.querySelector('.cms-kept__label, .bi-lock')).toBeNull();
        expect(mark.getAttribute('title')).toContain('Endnote');
        expect(mark.getAttribute('contenteditable')).toBe('false');
        expect(host.querySelector('[data-kept-fragment="e2"]')!.className, 'only a mark in the text is one').toBe('cms-kept');

        const asked: KeptRemoveRequest[] = [];
        host.addEventListener(KEPT_REMOVE_EVENT, e => asked.push((e as CustomEvent<KeptRemoveRequest>).detail));
        mark.querySelector<HTMLButtonElement>('.cms-kept__remove')!.click();
        expect(asked).toEqual([{ id: 'e1', label: 'Endnote' }]);
        other.commands.selectAll();
        other.commands.deleteSelection();
        expect(keptIdsOf(other.state.doc)).toEqual(['e1', 'e2']);
        other.destroy();
    });

    it('an edit that would lose one is refused: selecting all and deleting leaves the document as it was', () => {
        editor.commands.selectAll();
        editor.commands.deleteSelection();
        expect(keptIdsOf(editor.state.doc)).toEqual(['f1', 'f2']);
        expect(editor.getText()).toContain('Before');
    });

    it('the control: an edit around them goes through', () => {
        editor.commands.insertContentAt(1, 'Now ');
        expect(editor.getText()).toContain('Now Before');
        expect(keptIdsOf(editor.state.doc)).toEqual(['f1', 'f2']);
    });

    it('a copy, or an id the document did not open with, is never let in', () => {
        editor.commands.insertContentAt(1, '<div data-kept-fragment="f1" data-kind="chart" data-label="Chart: Sales"></div>');
        expect(keptIdsOf(editor.state.doc)).toEqual(['f1', 'f2']);
        editor.commands.insertContentAt(1, '<div data-kept-fragment="forged" data-kind="x" data-label="x"></div>');
        expect(keptIdsOf(editor.state.doc)).toEqual(['f1', 'f2']);
    });

    it('Remove asks the host; removeKeptFragment is the one way out, and undo brings it back', () => {
        const asked: KeptRemoveRequest[] = [];
        host.addEventListener(KEPT_REMOVE_EVENT, e => asked.push((e as CustomEvent<KeptRemoveRequest>).detail));
        host.querySelector<HTMLButtonElement>('.cms-kept__remove')!.click();
        expect(asked).toEqual([{ id: 'f1', label: 'Chart: Sales' }]);
        expect(keptIdsOf(editor.state.doc), 'nothing removed until the host says so').toEqual(['f1', 'f2']);

        expect(editor.commands.removeKeptFragment('f1')).toBe(true);
        expect(keptIdsOf(editor.state.doc)).toEqual(['f2']);
        editor.commands.undo();
        expect(keptIdsOf(editor.state.doc)).toEqual(['f1', 'f2']);
    });

    it('replacing the whole document cannot drop them or bring in new ones: a document is loaded by a new editor', () => {
        editor.commands.setContent('<p>x</p><div data-kept-fragment="g9" data-kind="ole" data-label="Embedded object"></div>');
        expect(keptIdsOf(editor.state.doc)).toEqual(['f1', 'f2']);
        const other = new Editor({
            extensions: [Document, Paragraph, Text, KeptFragmentNode, KeptFragmentInlineNode, KeptFragmentGuard],
            content: '<p>x</p><div data-kept-fragment="g9" data-kind="ole" data-label="Embedded object"></div>',
        });
        expect(keptIdsOf(other.state.doc)).toEqual(['g9']);
        other.commands.insertContentAt(1, '<div data-kept-fragment="f1" data-kind="chart" data-label="Chart"></div>');
        expect(keptIdsOf(other.state.doc), 'f1 belongs to another document').toEqual(['g9']);
        other.destroy();
    });

});
