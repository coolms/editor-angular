import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import History from '@tiptap/extension-history';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';

import {
    FootnoteReferenceNode,
    footnoteIdsInDocument,
    nextFootnoteId,
} from './footnote-reference-node';
import { paginationKey } from '../../pagination/pagination-extension';
import { KeptFragmentInlineNode } from '../kept-fragment/kept-fragment-nodes';
import { SectionBreakNode } from '../page-break/section-break-node';
import { createNoteNumbers, noteMarksOf, noteText, renumbered, type DocumentNoteNumbering, type NoteMark } from './note-numbers';

/**
 * Which note a new marker points at.
 *
 * The handler cannot see the note BODIES -- they live in the `.ddoc` the dialog
 * holds -- so it allocates from the references it can see. Every case below is a
 * way that allocation could hand out an id somebody is already using.
 */
describe('footnote ids in a document', () => {
    let element: HTMLElement;

    const editor = (html: string): Editor => new Editor({
        element,
        extensions: [Document, Paragraph, Text, FootnoteReferenceNode],
        content: html,
    });

    beforeEach(() => {
        element = document.createElement('div');
        document.body.appendChild(element);
    });

    afterEach(() => element.remove());

    it('reads the ids in document order', () => {
        const found = footnoteIdsInDocument(
            editor('<p>a<sup data-footnote="7">7</sup></p><p>b<sup data-footnote="2">2</sup></p>').state.doc,
        );

        expect(found).toEqual([7, 2]);
    });

    it('reports an id once however many markers point at it', () => {
        const found = footnoteIdsInDocument(
            editor('<p><sup data-footnote="3">3</sup><sup data-footnote="3">3</sup></p>').state.doc,
        );

        expect(found).toEqual([3]);
    });

    it('starts at one in a document with no notes', () => {
        expect(nextFootnoteId(editor('<p>plain</p>').state.doc)).toBe(1);
    });

    /**
     *  One more than the HIGHEST, not one more than the count. Deleting the
     * second of three markers would make a count-based rule hand out 3 again,
     * and the new marker would land on a note that is still there -- the seam
     * keeps a body whose reference has gone.
     */
    it('takes one more than the highest id, not one more than the count', () => {
        const doc = editor(
            '<p><sup data-footnote="1">1</sup><sup data-footnote="3">3</sup></p>',
        ).state.doc;

        expect(nextFootnoteId(doc)).toBe(4);
    });

    /**
     * A marker naming a reserved id is not a reference: OOXML keeps -1 and 0
     * for the two separator notes, so one of those points at a horizontal rule.
     */
    it('ignores an id below one in parsed markup', () => {
        const doc = editor('<p><sup data-footnote="0">0</sup></p>').state.doc;

        expect(footnoteIdsInDocument(doc)).toEqual([]);
        expect(nextFootnoteId(doc)).toBe(1);
    });

    /**
     *  And the same for a node built PROGRAMMATICALLY, which is the only way
     * the reader's own guard can be reached -- and the reason it is not dead
     * code. `parseHTML` already refuses a reserved id, so a test that went
     * through markup could not tell whether this reader checks at all: found by
     * mutation, where gutting the check left the markup-driven test green.
     *
     * Attributes are not validated by ProseMirror, so `insertContent` -- which
     * is how the toolbar's own handler inserts -- can carry anything a caller
     * passes it.
     */
    it('ignores an id below one on a node that was not parsed', () => {
        const instance = editor('<p>a</p>');
        const reference = instance.schema.nodes['footnoteReference']!.create({ id: 0 });
        const doc = instance.state.doc.copy(
            instance.state.doc.content.addToStart(
                instance.schema.nodes['paragraph']!.create(null, reference),
            ),
        );

        expect(footnoteIdsInDocument(doc)).toEqual([]);
    });
});

/** The id in the markup is a key; the number is the note's place, written and started as the file says. */
describe('the numbers the marks of notes show', () => {
    let element: HTMLElement;
    let told: (readonly NoteMark[])[];
    let instance: Editor;

    const foot = (id: number): string => `<sup data-footnote="${id}">${id}</sup>`;
    const end = (id: string): string => `<span data-kept-fragment="${id}" data-kind="endnote" data-label="Endnote"></span>`;
    const BREAK = '<hr data-section-break>';

    const open = (html: string, numbering: DocumentNoteNumbering | null = null): Editor => {
        told = [];
        instance = new Editor({
            element,
            extensions: [Document, Paragraph, Text, History, FootnoteReferenceNode, KeptFragmentInlineNode, SectionBreakNode,
                createNoteNumbers(() => numbering, marks => told.push(marks))],
            content: html,
        });

        return instance;
    };
    const shown = (): string[] => noteMarksOf(instance.state).map(mark => mark.number);
    const breakAt = (which: number): number => {
        const at: number[] = [];
        instance.state.doc.descendants((node, pos) => { if ('sectionBreak' === node.type.name) at.push(pos); });

        return at[which];
    };

    beforeEach(() => {
        element = document.createElement('div');
        document.body.appendChild(element);
    });

    afterEach(() => {
        instance.destroy();
        element.remove();
    });

    it('writes a number in each format of a Word file', () => {
        open('<p>a</p>');
        const written = (format: string, values: number[], pattern?: string): string[] => values.map(value => noteText(value, { format, ...(pattern ? { pattern } : {}) }));
        expect(written('decimal', [1, 12])).toEqual(['1', '12']);
        expect(written('lowerRoman', [1, 4, 9, 14, 40, 90, 400, 1994])).toEqual(['i', 'iv', 'ix', 'xiv', 'xl', 'xc', 'cd', 'mcmxciv']);
        expect(written('upperRoman', [3, 49])).toEqual(['III', 'XLIX']);
        expect(written('lowerLetter', [1, 26, 27, 53])).toEqual(['a', 'z', 'aa', 'aaa']);
        expect(written('upperLetter', [2, 28])).toEqual(['B', 'BB']);
        expect(written('chicago', [1, 2, 3, 4, 5, 9])).toEqual(['*', '\u2020', '\u2021', '\u00a7', '**', '***']);
        expect(written('numberInDash', [2])).toEqual(['- 2 -']);
        expect(written('decimalZero', [9, 10])).toEqual(['09', '10']);
        expect(written('custom', [7, 1000], '001, 002, 003, ...')).toEqual(['007', '1000']);
        expect(written('custom', [7], 'one, two')).toEqual(['7']);
        expect(written('none', [1])).toEqual(['']);
        expect(written('hindiNumbers', [3]), 'one this editor does not know').toEqual(['3']);
        expect(written('lowerRoman', [0]), 'a file may start at nothing').toEqual(['0']);
    });

    it('writes digits where a made file would have a mark of millions of characters', () => {
        open('<p>a</p>');
        for (const format of ['lowerRoman', 'upperRoman', 'lowerLetter', 'upperLetter', 'chicago']) {
            const largest = noteText(16383, { format });
            expect(largest, format).not.toMatch(/\d/);
            expect(largest.length, format).toBeLessThanOrEqual(4096);
            expect(noteText(16384, { format }), format).toBe('16384');
            expect(noteText(999_999_999, { format }), format).toBe('999999999');
        }
        expect(noteText(999_999_999, { format: 'numberInDash' }), 'one that does not grow keeps its form').toBe('- 999999999 -');
        expect(noteText(7, { format: 'custom', pattern: `${'0'.repeat(9)}1, ` })).toBe('0000000007');
        expect(noteText(7, { format: 'custom', pattern: `${'0'.repeat(1_000_000)}1, ` }), 'a pattern of zeros').toBe('7');
    });

    it('counts each kind on its own: 1, 2, 3 and i, ii, iii where the file says nothing', () => {
        open(`<p>a${foot(7)}b${end('e1')}c${foot(2)}</p><p>d${end('e2')}</p>`);
        expect(noteMarksOf(instance.state).map(({ kind, id, number }) => [kind, id, number])).toEqual([
            ['footnote', 7, '1'], ['endnote', null, 'i'], ['footnote', 2, '2'], ['endnote', null, 'ii'],
        ]);
    });

    it('takes what the document says, and what a section says over it, key by key', () => {
        open(`<p>${foot(1)}${foot(2)}</p>${BREAK}<p>${foot(3)}</p>${BREAK}<p>${foot(4)}${end('e')}</p>`, {
            document: { footnote: { format: 'lowerRoman', start: 5 }, endnote: { format: 'decimal' } },
            sections: [null, { footnote: { restart: 'eachSect' } }, { footnote: { format: 'upperLetter' } }],
        });
        expect(shown()).toEqual(['v', 'vi', 'v', 'F', '1']);
    });

    it('starts anew on each page where the file says so', () => {
        open(`<p>a${foot(1)}b${foot(2)}c${foot(3)}</p>`, { document: { footnote: { restart: 'eachPage' } } });
        expect(shown()).toEqual(['1', '2', '3']);
        const [, second] = noteMarksOf(instance.state);
        instance.view.dispatch(instance.state.tr.setMeta(paginationKey, [{ pos: second.pos, heightPx: 40, page: 1 }]));
        expect(shown(), 'the page opens with the second').toEqual(['1', '1', '2']);

        instance.commands.insertContentAt(1, `new${foot(4)} `);
        expect(shown(), 'the page moves with its text').toEqual(['1', '2', '1', '2']);
    });

    it('gives the text before a deleted break what the section after it says, and all of it back on undo', () => {
        open(`<p>${foot(1)}</p>${BREAK}<p>${foot(2)}</p>${BREAK}<p>${foot(3)}</p>`, {
            sections: [{ footnote: { format: 'upperRoman' } }, { footnote: { format: 'lowerLetter' } }, {}],
        });
        expect(shown()).toEqual(['I', 'b', '3']);
        instance.commands.deleteRange({ from: breakAt(0), to: breakAt(0) + 1 });
        expect(shown()).toEqual(['a', 'b', '3']);
        instance.commands.undo();
        expect(shown()).toEqual(['I', 'b', '3']);
        // Behind the first note, which it then ends the section of.
        instance.commands.insertContentAt(breakAt(0), BREAK);
        expect(instance.getHTML().split('data-section-break').length - 1, 'a third break').toBe(3);
        expect(shown(), 'a new break leaves both halves what the whole said').toEqual(['I', 'b', '3']);
        instance.commands.deleteRange({ from: breakAt(2), to: breakAt(2) + 1 });
        expect(shown()).toEqual(['I', '2', '3']);
    });

    it('draws the number on the mark, and saves nothing of it', () => {
        const html = `<p>a${foot(7)}b${foot(2)}</p>`;
        open(html, { document: { footnote: { format: 'lowerRoman' } } });
        const marks = [...element.querySelectorAll('sup')];
        expect(marks.map(mark => [mark.getAttribute('data-note-number'), mark.getAttribute('data-footnote'), mark.textContent])).toEqual([['i', '7', ''], ['ii', '2', '']]);
        expect(instance.getHTML()).toBe(html);

        instance.commands.insertContentAt(1, { type: 'footnoteReference', attrs: { id: 9 } });
        expect([...element.querySelectorAll('sup')].map(mark => mark.getAttribute('data-note-number'))).toEqual(['i', 'ii', 'iii']);
    });

    it('tells the numbers at the start and when they change, and not at every letter', () => {
        open(`<p>a${foot(1)}b${foot(2)}</p>`);
        const words = (): string[] => told.map(marks => marks.map(mark => `${mark.id}:${mark.number}`).join(' '));
        expect(words()).toEqual(['1:1 2:2']);
        instance.commands.insertContentAt(1, 'letter');
        expect(words()).toEqual(['1:1 2:2']);
        instance.view.dispatch(renumbered(instance.state.tr, { document: { footnote: { format: 'lowerLetter' } } }));
        expect(words()).toEqual(['1:1 2:2', '1:a 2:b']);
        instance.commands.undo();
        expect(shown(), 'a file\'s numbering is no step of the author\'s').toEqual(['a', 'b']);
        expect(instance.getText()).not.toContain('letter');
    });
});
