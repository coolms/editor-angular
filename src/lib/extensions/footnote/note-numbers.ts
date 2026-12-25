import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

import { paginationKey, type PageGap } from '../../pagination/pagination-extension';
import { KEPT_ENDNOTE, KEPT_INLINE } from '../kept-fragment/kept-fragment-nodes';
import { SECTION_BREAK_NODE_NAME } from '../page-break/section-break-node';
import { FOOTNOTE_REFERENCE_NODE_NAME } from './footnote-reference-node';

export type NoteKind = 'footnote' | 'endnote';

/** How a file numbers one kind of note, each key as the file states it and absent when it states none. */
export interface NoteNumbering {
    /** `w:numFmt`: `decimal`, `lowerRoman`, `chicago`; `custom` comes with its `pattern`. */
    readonly format?: string;
    /** A custom format, by its first numbers: `001, 002, 003, ...`. */
    readonly pattern?: string;
    readonly start?: number;
    /** `w:numRestart`: `continuous`, `eachSect` or `eachPage`. */
    readonly restart?: string;
}

export type NoteNumberings = Readonly<Partial<Record<NoteKind, NoteNumbering>>>;

/** What a document says of its notes' numbers, and what each of its sections says over that, key by key. */
export interface DocumentNoteNumbering {
    readonly document?: NoteNumberings | null;
    /** By the section's place in the document; a section that says nothing is null or left out. */
    readonly sections?: readonly (NoteNumberings | null | undefined)[];
}

/** One mark in the text and the number it shows. */
export interface NoteMark {
    readonly pos: number;
    readonly size: number;
    readonly kind: NoteKind;
    /** The footnote's id; null for an endnote, which the editor holds as a kept piece. */
    readonly id: number | null;
    readonly number: string;
}

/** What Word numbers a kind of note with when the file says nothing. */
const UNSTATED: Readonly<Record<NoteKind, NoteNumbering>> = { footnote: { format: 'decimal' }, endnote: { format: 'lowerRoman' } };

const ROMAN: readonly (readonly [number, string])[] = [
    [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'],
    [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i'],
];

/** The Chicago order of note symbols, each doubled when all four are used. */
const SYMBOLS = ['*', '\u2020', '\u2021', '\u00a7'];

function roman(value: number): string {
    let left = value;
    let out = '';
    for (const [amount, numeral] of ROMAN) {
        for (; left >= amount; left -= amount) out += numeral;
    }

    return out;
}

/** The one of `signs` for a value, repeated once more each time they are used up: a to z, then aa, bb. */
function repeated(value: number, signs: readonly string[]): string {
    return signs[(value - 1) % signs.length].repeat(Math.ceil(value / signs.length));
}

const LETTERS = [...'abcdefghijklmnopqrstuvwxyz'];

/**
 * The largest number written in numerals, letters or symbols. Those grow with the number, and a file may start its notes
 * at any: at a billion one mark would be millions of characters, and the document would not open.
 */
const LARGEST_SPELLED = 16383;
const SPELLED: ReadonlySet<string> = new Set(['lowerRoman', 'upperRoman', 'lowerLetter', 'upperLetter', 'chicago']);

/** How a custom format pads its first number. One with more zeros than this pads nothing, for the same reason. */
const PADDED_ONE = /^0{0,9}1(?=\D|$)/;

/**
 * A note's number as the file writes it. A format this editor does not know, and a number too large for its format, are
 * written in digits.
 */
export function noteText(value: number, { format, pattern }: NoteNumbering): string {
    if ('none' === format) return '';
    if (value < 1) return String(value);
    switch (value > LARGEST_SPELLED && SPELLED.has(format ?? '') ? 'decimal' : format) {
        case 'lowerRoman': return roman(value);
        case 'upperRoman': return roman(value).toUpperCase();
        case 'lowerLetter': return repeated(value, LETTERS);
        case 'upperLetter': return repeated(value, LETTERS).toUpperCase();
        case 'chicago': return repeated(value, SYMBOLS);
        case 'numberInDash': return `- ${value} -`;
        case 'decimalZero': return String(value).padStart(2, '0');
        case 'custom': return String(value).padStart((PADDED_ONE.exec(pattern ?? '') ?? [''])[0].length, '0');
        default: return String(value);
    }
}

function kindOf(node: ProseMirrorNode): NoteKind | null {
    if (FOOTNOTE_REFERENCE_NODE_NAME === node.type.name) return 'footnote';

    return KEPT_INLINE === node.type.name && KEPT_ENDNOTE === node.attrs['kind'] ? 'endnote' : null;
}

/**
 * What a document says of its notes' numbers, each section's part held by the break that ends the section, as Word
 * holds it: without the break the text is of the section after it, and an undo that brings the break back brings what
 * it says back too.
 */
interface Said {
    readonly document: NoteNumberings;
    readonly byBreak: WeakMap<ProseMirrorNode, NoteNumberings>;
    /** The last section's, which no break ends. */
    readonly last: NoteNumberings;
}

function breaksOf(doc: ProseMirrorNode): ProseMirrorNode[] {
    const breaks: ProseMirrorNode[] = [];
    doc.descendants((node) => {
        if (SECTION_BREAK_NODE_NAME === node.type.name) breaks.push(node);

        return !node.isTextblock;
    });

    return breaks;
}

function saidOf(doc: ProseMirrorNode, numbering: DocumentNoteNumbering | null): Said {
    const breaks = breaksOf(doc);
    const byBreak = new WeakMap<ProseMirrorNode, NoteNumberings>();
    breaks.forEach((node, section) => byBreak.set(node, numbering?.sections?.[section] ?? {}));

    return { document: numbering?.document ?? {}, byBreak, last: numbering?.sections?.[breaks.length] ?? {} };
}

/** What each section says now. A break the file did not have leaves both halves what the whole said. */
function sectionsOf(doc: ProseMirrorNode, { byBreak, last }: Said): NoteNumberings[] {
    let following = last;

    return [last, ...breaksOf(doc).reverse().map((node) => (following = byBreak.get(node) ?? following))].reverse();
}

/** Every note's mark in the order of the text, with its number. A page is that of the text the mark stands in. */
function marksOf(doc: ProseMirrorNode, said: Said, pageAt: (pos: number) => number): NoteMark[] {
    const sections = sectionsOf(doc, said);
    const marks: NoteMark[] = [];
    const last: Partial<Record<NoteKind, { value: number; section: number; page: number }>> = {};
    let section = 0;

    doc.descendants((node, pos) => {
        if (SECTION_BREAK_NODE_NAME === node.type.name) {
            section += 1;

            return false;
        }
        const kind = kindOf(node);
        if (null === kind) return true;

        const how: NoteNumbering = { ...UNSTATED[kind], ...said.document[kind], ...sections[section]?.[kind] };
        const before = last[kind];
        const page = pageAt(pos);
        const anew = undefined === before
            || ('eachSect' === how.restart && before.section !== section)
            || ('eachPage' === how.restart && before.page !== page);
        const value = anew ? how.start ?? 1 : before.value + 1;
        last[kind] = { value, section, page };
        const id: unknown = node.attrs['id'];
        marks.push({ pos, size: node.nodeSize, kind, id: 'number' === typeof id ? id : null, number: noteText(value, how) });

        return false;
    });

    return marks;
}

interface Held {
    readonly said: Said;
    readonly gaps: readonly Pick<PageGap, 'pos' | 'page'>[];
    readonly marks: readonly NoteMark[];
    readonly drawn: DecorationSet;
}

export const noteNumbersKey = new PluginKey<Held>('coolmsNoteNumbers');

/** The numbers the marks show now, by their place: what the layout measures. */
export function noteMarksOf(state: EditorState): readonly NoteMark[] {
    return noteNumbersKey.getState(state)?.marks ?? [];
}

/** A transaction that gives the mounted editor another numbering; it changes no text. */
export function renumbered(tr: Transaction, numbering: DocumentNoteNumbering | null): Transaction {
    return tr.setMeta(noteNumbersKey, { numbering }).setMeta('addToHistory', false);
}

function held(doc: ProseMirrorNode, said: Said, gaps: Held['gaps']): Held {
    const pageAt = (pos: number): number => gaps.reduce((page, gap) => (gap.pos <= pos ? Math.max(page, gap.page) : page), 0);
    const marks = marksOf(doc, said, pageAt);

    return {
        said,
        gaps,
        marks,
        drawn: DecorationSet.create(doc, marks.map(({ pos, size, number }) =>
            Decoration.node(pos, pos + size, { 'data-note-number': number }))),
    };
}

/**
 * The number on each note's mark: its place among the notes, written, started and started anew as the file says. The id
 * in the markup is a key and says nothing of that. Drawn only, so nothing of it is saved.
 *
 * `numbering` is asked when the editor is made, so one that came while the text was read is not missed. `told` hears the
 * numbers at the start and whenever they change, for a list of the notes beside the text.
 */
export function createNoteNumbers(
    numbering: () => DocumentNoteNumbering | null,
    told: (marks: readonly NoteMark[]) => void = () => undefined,
): Extension {
    return Extension.create({
        name: 'coolmsNoteNumbers',

        addProseMirrorPlugins() {
            return [new Plugin<Held>({
                key: noteNumbersKey,
                state: {
                    init: (_config, { doc }) => held(doc, saidOf(doc, numbering()), []),
                    apply: (tr, before): Held => {
                        const given = tr.getMeta(noteNumbersKey) as { numbering: DocumentNoteNumbering | null } | undefined;
                        const pages = tr.getMeta(paginationKey) as PageGap[] | undefined;
                        if (!tr.docChanged && undefined === given && undefined === pages) return before;

                        return held(
                            tr.doc,
                            undefined === given ? before.said : saidOf(tr.doc, given.numbering),
                            pages ?? before.gaps.map(({ pos, page }) => ({ pos: tr.mapping.map(pos), page })),
                        );
                    },
                },
                props: { decorations: (state) => noteNumbersKey.getState(state)?.drawn },
                view: (view) => {
                    const said = (marks: readonly NoteMark[]): string => marks.map(({ kind, id, number }) => `${kind} ${id} ${number}`).join('\n');
                    let last = said(noteMarksOf(view.state));
                    told(noteMarksOf(view.state));

                    return {
                        update: ({ state }) => {
                            const now = said(noteMarksOf(state));
                            if (now === last) return;
                            last = now;
                            told(noteMarksOf(state));
                        },
                    };
                },
            })];
        },
    });
}
