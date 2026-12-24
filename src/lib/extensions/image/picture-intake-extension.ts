import { Extension } from '@tiptap/core';
import { Fragment, Slice, type Node, type Schema } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection, type SelectionBookmark, type Transaction } from '@tiptap/pm/state';
import { dropPoint } from '@tiptap/pm/transform';
import type { EditorView } from '@tiptap/pm/view';
import { pictureFrom, type FileRequest, type PictureFound } from './picture-source';

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        coolmsPictureIntake: {
            /**
             * Puts the picture of this site at an address into the document, as its bytes: where the selection ends, and
             * nothing selected is replaced. It is read first; one that cannot be had is told as a pasted one is.
             */
            insertPicture: (address: string, alt?: string | null) => ReturnType;
        };
    }
}

const POINTS_PER_PIXEL = 0.75;
const PICTURE = 'image';
/** One word with a dot in it, which may be a web address. */
const ADDRESS = /^\S+\.\S+$/;

export interface PictureIntakeOptions {
    /** The height a page leaves for the text, in points; null when there is no page. */
    readonly tallest: () => number | null;
    /** How many pictures of a paste or a drop did not come in, because a document cannot hold them. */
    readonly leftOut: (count: number) => void;
    readonly request: FileRequest;
}

/** What is being read, each with the place it goes to, which moves with the text around it. */
interface Waiting {
    readonly id: number;
    readonly place: SelectionBookmark;
}
type Change = { readonly add: Waiting } | { readonly remove: number };

const KEY = new PluginKey<readonly Waiting[]>('coolmsPictureIntake');

/**
 * A pasted or dropped picture comes in as a document can hold it, or not at all, and then it is said. A picture that
 * is only an address, or of a kind a Word file does not take, would be seen in the text and be missing in the file.
 *
 * - A picture file, or a picture copied by itself, comes in as its bytes; WebP, SVG and others become a PNG or a JPEG.
 * - One without a size gets its own, made smaller to fit the page.
 * - What was copied or cut in this editor goes back in as it was.
 * - A link on it comes along, and leads where the rule for links lets it.
 */
export function createPictureIntake(options: PictureIntakeOptions): Extension {
    const intake = pictureIntake(options);

    return Extension.create({
        name: 'coolmsPictureIntake',
        // Before what pastes cells or guards the kept parts: those take the paste once its pictures are read.
        priority: 1000,
        addProseMirrorPlugins() {
            return [intake.plugin];
        },
        addCommands() {
            return {
                insertPicture: (address, alt) => ({ tr, view, dispatch }) => {
                    const place = behind(tr.selection);
                    if (place === null || !view.editable) return false;
                    if (dispatch) intake.insert(view, tr, view.state.schema.nodes[PICTURE].create({ src: address, alt: alt ?? null }), place);

                    return true;
                },
            };
        },
    });
}

interface PictureIntake {
    readonly plugin: Plugin<readonly Waiting[]>;
    /** Reads a picture once the transaction it is asked in has gone through, and puts it at a place in it. */
    readonly insert: (view: EditorView, tr: Transaction, picture: Node, place: SelectionBookmark) => void;
}

function pictureIntake(options: PictureIntakeOptions): PictureIntake {
    /** The addresses of the pictures last copied or cut here. */
    let own: ReadonlySet<string> = new Set();
    /** From another place that writes sizes in points, as this editor does. */
    let inPoints = false;
    let last = 0;
    let handingOver = false;

    const takeIn = (view: EditorView, event: ClipboardEvent, slice: Slice, place: SelectionBookmark): Promise<void> => {
        const id = ++last;
        change(view, { add: { id, place } });

        return readIn(view, event, slice, { id, place }, inPoints, own);
    };

    /** Reads the pictures of a slice and puts it where its place is by then; without a paste no other part has a say. */
    const readIn = async (view: EditorView, event: ClipboardEvent | null, slice: Slice, { id, place }: Waiting, points: boolean, kept: ReadonlySet<string>): Promise<void> => {
        const room = { width: roomAt(view, place.resolve(view.state.doc).from), height: options.tallest() };
        const sources = picturesOf(slice.content).filter((one) => !kept.has(addressOf(one)));
        const found = new Map<Node, PictureFound | null>();
        await Promise.all(sources.map(async (one) => found.set(one, await pictureFrom(FILES.get(one) ?? addressOf(one), options.request).catch(() => null))));
        if (view.isDestroyed) return;

        const waiting = KEY.getState(view.state)?.find((one) => one.id === id);
        change(view, { remove: id });
        if (waiting === undefined || !view.editable) {
            options.leftOut(sources.length);

            return;
        }
        const ready = new Slice(mapped(slice.content, (one) => {
            const picture = found.get(one);

            return picture === undefined ? one : picture === null ? null : sized(one, picture, points, room);
        }), slice.openStart, slice.openEnd);
        const missing = [...found.values()].filter((one) => one === null).length;
        if (hasContent(ready.content)) {
            view.dispatch(view.state.tr.setSelection(waiting.place.resolve(view.state.doc)));
            handingOver = true;
            try {
                put(view, event, ready);
            } finally {
                handingOver = false;
            }
        }
        if (missing > 0) options.leftOut(missing);
    };

    /** Whether this takes the paste or the drop upon itself. */
    const takes = (view: EditorView, event: Event, data: DataTransfer | null, slice: Slice, place: (slice: Slice) => SelectionBookmark | null): boolean => {
        const images = Array.from(data?.files ?? []).filter((file) => file.type.startsWith('image/'));
        const pictures = picturesOf(slice.content);
        // A picture copied by itself comes as an address and as a file; words with a picture of themselves are words.
        const files = images.length > 0 && images.length >= pictures.length && !hasWords(slice.content, data) && !pictures.some((one) => own.has(addressOf(one)));
        if (!files && pictures.every((one) => own.has(addressOf(one)))) return false;
        const taken = files ? ofFiles(view.state.schema, images, pictures) : slice;
        const at = place(taken);
        if (at === null) return false;
        void takeIn(view, event as ClipboardEvent, taken, at);

        return true;
    };

    const insert: PictureIntake['insert'] = (view, tr, picture, place) => {
        const waiting = { id: ++last, place };
        tr.setMeta(KEY, { add: waiting } satisfies Change);
        void Promise.resolve().then(() => (view.isDestroyed ? undefined : readIn(view, null, new Slice(Fragment.from(picture), 0, 0), waiting, true, new Set())));
    };

    const plugin = new Plugin<readonly Waiting[]>({
        key: KEY,
        state: {
            init: () => [],
            apply(tr, before) {
                const said = tr.getMeta(KEY) as Change | undefined;
                const moved = tr.docChanged ? before.map((one) => ({ ...one, place: one.place.map(tr.mapping) })) : before;
                if (said === undefined) return moved;

                return 'add' in said ? [...moved, said.add] : moved.filter((one) => one.id !== said.remove);
            },
        },
        props: {
            transformCopied(slice) {
                own = new Set(picturesOf(slice.content).map(addressOf));

                return slice;
            },
            transformPastedHTML(html) {
                inPoints = html.includes('data-pm-slice');

                return html;
            },
            handlePaste(view, event, slice) {
                if (handingOver) return false;
                if (takes(view, event, event.clipboardData, slice, () => view.state.selection.getBookmark())) return true;
                // An address pasted over a selected picture takes its place, as any words do; it does not become its link.
                const { selection } = view.state;
                if (!(selection instanceof NodeSelection) || selection.node.type.name !== PICTURE || !ADDRESS.test(slice.content.textBetween(0, slice.content.size, '\n', ' '))) return false;
                view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'));

                return true;
            },
            handleDrop(view, event, slice) {
                // Its own text dragged to another place takes its pictures along as they are.
                if (view.dragging) return false;

                return takes(view, event, event.dataTransfer, slice, (taken) => {
                    const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
                    if (at === null) return null;
                    const { doc } = view.state;

                    return TextSelection.near(doc.resolve(dropPoint(doc, at.pos, taken) ?? at.pos)).getBookmark();
                });
            },
        },
    });

    return { plugin, insert };
}

/** The file a picture node was made for, until it is read. */
const FILES = new WeakMap<Node, File>();

function ofFiles(schema: Schema, files: readonly File[], pictures: readonly Node[]): Slice {
    const nodes = files.map((file, at) => {
        const node = schema.nodes[PICTURE].create({ ...pictures.at(at)?.attrs, src: '' }, null, pictures.at(at)?.marks);
        FILES.set(node, file);

        return node;
    });

    return new Slice(Fragment.fromArray(nodes), 0, 0);
}

const addressOf = (picture: Node): string => String(picture.attrs['src'] ?? '');

function picturesOf(content: Fragment): Node[] {
    const out: Node[] = [];
    content.descendants((node) => {
        if (node.type.name === PICTURE) out.push(node);
    });

    return out;
}

/** Whether there is text beside the pictures; the names a system gives for copied files are none. */
function hasWords(content: Fragment, data: DataTransfer | null): boolean {
    const names = Array.from(data?.files ?? []).map((file) => file.name);
    const lines = content.textBetween(0, content.size, '\n', '\n').split('\n').map((line) => line.trim()).filter((line) => line !== '');
    if (lines.length === 0) return false;
    if (data?.getData('text/html') !== '') return true;

    return !lines.every((line) => names.some((name) => line.endsWith(name) || line.endsWith(encodeURIComponent(name))));
}

/** Whether anything is left to put in: words, or something that stands by itself. */
function hasContent(content: Fragment): boolean {
    let found = false;
    content.descendants((node) => {
        found ||= node.isLeaf || node.type.spec['tableRole'] === 'table';
    });

    return found;
}

/** The content with each picture replaced; one that has become null is taken out. */
function mapped(content: Fragment, replace: (picture: Node) => Node | null): Fragment {
    const out: Node[] = [];
    content.forEach((node) => {
        const next = node.type.name === PICTURE ? replace(node) : node.isLeaf ? node : node.copy(mapped(node.content, replace));
        if (next !== null) out.push(next);
    });

    return Fragment.fromArray(out);
}

/** The picture with its bytes and a size in points that the page has room for, in its own shape. */
function sized(node: Node, found: PictureFound, inPoints: boolean, room: { readonly width: number | null; readonly height: number | null }): Node {
    const unit = inPoints ? 1 : POINTS_PER_PIXEL;
    const asked = { width: sizeOf(node, 'width', unit), height: sizeOf(node, 'height', unit) };
    const shape = found.height / found.width;
    let width = asked.width ?? (asked.height === null ? found.width : asked.height / shape);
    let height = asked.height ?? width * shape;
    const fit = Math.min(1, (room.width ?? width) / width, (room.height ?? height) / height);
    width *= fit;
    height *= fit;

    return node.type.create({ ...node.attrs, outOfReach: false, src: found.src, width: tenth(width), height: tenth(height) }, null, node.marks);
}

function sizeOf(node: Node, side: 'width' | 'height', unit: number): number | null {
    const value: unknown = node.attrs[side];

    return typeof value === 'number' ? value * unit : null;
}

const tenth = (value: number): number => Math.max(1, Math.round(value * 10) / 10);

/** The width of the text at a place, in points: what a picture there may take. */
function roomAt(view: EditorView, pos: number): number | null {
    const { node } = view.domAtPos(pos);
    const element = node instanceof HTMLElement ? node : node.parentElement;
    const block = element?.closest<HTMLElement>('p, h1, h2, h3, h4, h5, h6, li, td, th') ?? view.dom;

    return block.clientWidth > 0 ? block.clientWidth * POINTS_PER_PIXEL : null;
}

function change(view: EditorView, said: Change): void {
    view.dispatch(view.state.tr.setMeta(KEY, said).setMeta('addToHistory', false));
}

/** Where the text goes on behind what is selected: a chosen picture takes the place of nothing. */
function behind(selection: Selection): SelectionBookmark | null {
    const { $to } = selection;
    if ($to.parent.inlineContent) return TextSelection.create($to.doc, $to.pos).getBookmark();
    // Behind a table or another block; for selected cells, inside the cell.
    const first = selection instanceof NodeSelection ? 1 : -1;

    return (Selection.findFrom($to, first, true) ?? Selection.findFrom($to, -first, true))?.getBookmark() ?? null;
}

/** As the editor pastes by itself, after whoever else has a say in a paste. */
function put(view: EditorView, event: ClipboardEvent | null, slice: Slice): void {
    if (event !== null && view.someProp('handlePaste', (handle) => handle(view, event, slice))) return;
    const single = slice.openStart === 0 && slice.openEnd === 0 && slice.content.childCount === 1 ? slice.content.firstChild : null;
    const tr = single === null ? view.state.tr.replaceSelection(slice) : view.state.tr.replaceSelectionWith(single, false);
    view.dispatch(tr.scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'));
}
