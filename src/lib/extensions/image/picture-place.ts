import { Fragment, Slice, type Node as PmNode } from '@tiptap/pm/model';
import { Plugin, type EditorState, type Transaction } from '@tiptap/pm/state';

/** How the text goes round a picture that stands beside it; one without it stands in the line, as a letter. */
export const PICTURE_WRAP_ATTRIBUTE = 'data-wrap';

/** Where such a picture stands, in the words the place of a floating table is told in. */
export const PICTURE_PLACE_ATTRIBUTE = 'data-float';

/** The file's own drawing of the picture, by its id: the border and all else the editor does not know stay in it. */
export const PICTURE_DRAWING_ATTRIBUTE = 'data-kept-fragment';

/** A wrap the file has and the editor does not offer, such as along the outline; it means something in that drawing alone. */
const WRAP_OF_THE_FILE = 'other';
const WRAPS: readonly string[] = ['square', 'above-below', WRAP_OF_THE_FILE];

const PICTURE = 'image';

/** An attribute that is kept as it came and written only where there is one. */
function kept(attribute: string, name: string, takes: (value: string) => boolean = () => true) {
    return {
        default: null as string | null,
        parseHTML: (element: HTMLElement): string | null => {
            const value = element.getAttribute(attribute);

            return value !== null && value !== '' && takes(value) ? value : null;
        },
        renderHTML: (attrs: Record<string, unknown>): Record<string, string> => {
            const value = attrs[name];

            return typeof value === 'string' ? { [attribute]: value } : {};
        },
    };
}

/** What a document says of a picture beside its text. None of it is drawn: the picture is shown in the line. */
export function placeAttributes() {
    return {
        wrap: kept(PICTURE_WRAP_ATTRIBUTE, 'wrap', (value) => WRAPS.includes(value)),
        place: kept(PICTURE_PLACE_ATTRIBUTE, 'place'),
        drawing: kept(PICTURE_DRAWING_ATTRIBUTE, 'drawing'),
    };
}

/** What a picture without its drawing no longer has. */
const withoutDrawing = (attrs: Readonly<Record<string, unknown>>): Record<string, null> =>
    ({ drawing: null, ...(attrs['wrap'] === WRAP_OF_THE_FILE ? { wrap: null, place: null } : {}) });

/** A piece of a document with the drawing of every picture in it changed; what holds none is the same node. */
function withDrawings(content: Fragment, change: (drawing: string) => string | null): Fragment {
    const nodes: PmNode[] = [];
    content.forEach((node) => {
        const drawing: unknown = node.type.name === PICTURE ? node.attrs['drawing'] : null;
        if (typeof drawing === 'string') {
            const next = change(drawing);
            nodes.push(node.type.create({ ...node.attrs, ...(next === null ? withoutDrawing(node.attrs) : { drawing: next }) }, null, node.marks));
        } else {
            const inside = withDrawings(node.content, change);
            nodes.push(inside === node.content ? node : node.copy(inside));
        }
    });

    return nodes.some((node, at) => node !== content.child(at)) ? Fragment.fromArray(nodes) : content;
}

/** Where the pictures with a drawing stand, by it. */
function drawingsIn(content: PmNode | Fragment): Map<string, number[]> {
    const found = new Map<string, number[]>();
    content.descendants((node, pos) => {
        const drawing: unknown = node.type.name === PICTURE ? node.attrs['drawing'] : null;
        if (typeof drawing === 'string') found.set(drawing, [...(found.get(drawing) ?? []), pos]);
    });

    return found;
}

/** Whether a change puts in a picture that says it has a drawing: typing never does, and nothing is looked through then. */
const bringsOne = (tr: Transaction): boolean => tr.steps.some((step) => {
    const { slice } = step as { readonly slice?: Slice };

    return slice !== undefined && slice.size > 0 && drawingsIn(slice.content).size > 0;
});

/** Where a picture that stood here stands after these changes; null when it was taken out. */
function movedBy(changes: readonly Transaction[], from: number): number | null {
    let at = from;
    for (const { mapping } of changes) {
        const { pos, deletedAfter } = mapping.mapResult(at);
        if (deletedAfter) return null;
        at = pos;
    }

    return at;
}

/** Takes the drawing off every picture that is a second one of it: the one that was there keeps it, else the first. */
function oneOfEach(changes: readonly Transaction[], before: EditorState, now: EditorState): Transaction | null {
    if (!changes.some(bringsOne)) return null;
    const twice = [...drawingsIn(now.doc)].filter(([, places]) => places.length > 1);
    if (twice.length === 0) return null;
    const were = drawingsIn(before.doc);
    const { tr } = now;
    for (const [drawing, places] of twice) {
        const stayed = (were.get(drawing) ?? []).map((from) => movedBy(changes, from)).find((at) => at !== null && places.includes(at));
        for (const place of places.filter((one) => one !== (stayed ?? places[0]))) {
            for (const [name, value] of Object.entries(withoutDrawing(now.doc.nodeAt(place)?.attrs ?? {}))) tr.setNodeAttribute(place, name, value);
        }
    }

    return tr;
}

/**
 * A drawing is in one file, and there once. So a copy of a picture is a picture of its own and leaves the drawing to the
 * first, and one that is cut and put in elsewhere in the text takes it along. What is copied or dragged says which editor
 * it left, and what arrives from any other gives its drawing up: `f1` of one document is not `f1` of the next.
 */
export function ownDrawingsPlugin(): Plugin {
    const from = `@${Math.random().toString(36).slice(2)}`;
    const mapped = (slice: Slice, change: (drawing: string) => string | null): Slice =>
        new Slice(withDrawings(slice.content, change), slice.openStart, slice.openEnd);

    return new Plugin({
        props: {
            transformCopied: (slice) => mapped(slice, (drawing) => drawing + from),
            transformPasted: (slice) => mapped(slice, (drawing) => (drawing.endsWith(from) ? drawing.slice(0, -from.length) : null)),
        },
        appendTransaction: oneOfEach,
    });
}
