import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { UndoRedo } from '@tiptap/extensions';
import Link from '@tiptap/extension-link';
import { NodeSelection } from '@tiptap/pm/state';
import { DocumentImageNode } from './document-image-node';
import { createPictureIntake } from './picture-intake-extension';
import { isTurned } from './picture-source';

/**
 * Waits until no pasted picture is being read any more: each has come in by then, or was refused and said so. The intake keeps a
 * list of what it reads, so this takes as long as the reading does, on a busy machine too.
 */
const picturesRead = async (editor: Editor): Promise<void> => {
    const intake = editor.state.plugins.find((one) => (one as unknown as { key: string }).key.startsWith('coolmsPictureIntake$'))!;
    await vi.waitFor(() => { expect(intake.getState(editor.state), 'pictures still being read').toEqual([]); }, { timeout: 10_000, interval: 10 });
};

/** A picture in a document: drawn as large as it is on paper, and resized by a corner in the same measure. */
describe('a picture in a document', () => {
    const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    let editor: Editor;

    const open = (width: number, height: number, style = ''): void => {
        const place = document.body.appendChild(document.createElement('div'));
        place.style.cssText = `width: 600px; ${style}`;
        editor = new Editor({
            element: place, content: `<p><img src="${PIXEL}" width="${width}" height="${height}"></p>`,
            extensions: [Document, Paragraph, Text, UndoRedo, DocumentImageNode],
        });
    };
    afterEach(() => { const place = editor.view.dom.closest<HTMLElement>('div[style*="600px"]'); editor.destroy(); place?.remove(); });

    const pull = (corner: 'bottom-left' | 'bottom-right', by: number): void => {
        const handle = editor.view.dom.querySelector(`.cms-picture__corner--${corner}`)!;
        const mouse = (type: string, x: number) => new MouseEvent(type, { clientX: x, clientY: 50, bubbles: true, cancelable: true });
        handle.dispatchEvent(mouse('mousedown', 100));
        document.dispatchEvent(mouse('mousemove', 100 + by));
        document.dispatchEvent(mouse('mouseup', 100 + by));
    };
    const drawn = () => { const { offsetWidth, offsetHeight } = editor.view.dom.querySelector<HTMLImageElement>('.cms-picture img')!; return [offsetWidth, offsetHeight]; };
    const stated = () => /width="([\d.]+)" height="([\d.]+)"/.exec(editor.getHTML())!.slice(1).map(Number);

    it('is drawn in points, as it is printed, and saved as it came', () => {
        open(150, 75);
        expect(drawn()).toEqual([200, 100]);
        expect(stated()).toEqual([150, 75]);
        expect(editor.getHTML()).not.toContain('cms-picture');
    });

    it('a corner makes it larger or smaller in proportion, and one undo takes it back', () => {
        open(150, 75);
        pull('bottom-right', 40);
        expect(stated()).toEqual([180, 90]);
        expect(drawn()).toEqual([240, 120]);
        expect(editor.isActive('image'), 'it stays selected, to be pulled again').toBe(true);
        editor.commands.undo();
        expect(stated()).toEqual([150, 75]);
        expect(drawn()).toEqual([200, 100]);
        pull('bottom-left', 100);
        expect(stated()).toEqual([75, 37.5]);
    });

    it('never grows wider than the text around it, and one that is wider already can stay so', () => {
        open(150, 75);
        pull('bottom-right', 900);
        expect(stated()).toEqual([450, 225]);
        editor.commands.setContent(`<p><img src="${PIXEL}" width="600" height="300"></p>`);
        pull('bottom-right', 50);
        expect(stated()).toEqual([600, 300]);
        pull('bottom-right', -5000);
        expect(stated()).toEqual([12, 6]);
    });

    it('follows the pointer on a page drawn smaller', () => {
        open(150, 75, 'zoom: 0.5;');
        pull('bottom-right', 20);
        expect(stated()).toEqual([180, 90]);
    });

    it('a corner pressed and let go changes nothing', () => {
        open(150, 75);
        pull('bottom-right', 0);
        expect(stated()).toEqual([150, 75]);
        expect(editor.can().undo()).toBe(false);
    });
});

/** A picture that stands beside the text in its file: shown in the line, and saved as it came. */
describe('a picture beside the text', () => {
    const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    const PLACE = 'h:margin x:5669 v:text y:0 gap:180,180,0,0 overlap:overlap';
    const picture = (said: string): string => `<img src="${PIXEL}" width="113.39" height="113.39" ${said}>`;
    const placed = (drawing: string, wrap = 'square'): string => picture(`data-wrap="${wrap}" data-float="${PLACE}" data-kept-fragment="${drawing}"`);
    const open: Editor[] = [];
    const editorOf = (content: string): Editor => {
        const editor = new Editor({
            element: document.body.appendChild(document.createElement('div')), content,
            extensions: [Document, Paragraph, Text, UndoRedo, Link.configure({ openOnClick: false }), DocumentImageNode,
                createPictureIntake({ tallest: () => null, leftOut: () => undefined, request: () => Promise.resolve(null) })],
        });
        open.push(editor);

        return editor;
    };
    afterEach(() => { for (const editor of open.splice(0)) { const place = editor.view.dom.parentElement; editor.destroy(); place?.remove(); } });

    /** What each picture says, in the order of the text. */
    const said = (editor: Editor): unknown[][] => {
        const out: unknown[][] = [];
        editor.state.doc.descendants(({ type, attrs }) => { if (type.name === 'image') out.push([attrs['wrap'], attrs['place'], attrs['drawing']]); });

        return out;
    };
    const at = (editor: Editor, number = 0): number => {
        const places: number[] = [];
        editor.state.doc.descendants(({ type }, pos) => { if (type.name === 'image') places.push(pos); });

        return places[number];
    };
    const take = (editor: Editor, how: 'copy' | 'cut', number = 0): DataTransfer => {
        const clipboardData = new DataTransfer();
        editor.commands.setNodeSelection(at(editor, number));
        editor.view.dom.dispatchEvent(new ClipboardEvent(how, { clipboardData, bubbles: true, cancelable: true }));

        return clipboardData;
    };
    const paste = (editor: Editor, clipboardData: DataTransfer, place: number): void => {
        editor.commands.setTextSelection(place);
        editor.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    };
    const end = (editor: Editor): number => editor.state.doc.content.size - 1;

    it('comes back as it went in, with a wrap of the file\'s own too, and one in the line says nothing', () => {
        for (const wrap of ['square', 'above-below', 'other']) {
            const html = editorOf(`<p>Text ${placed('f1', wrap)}</p>`).getHTML();
            for (const attribute of [`data-wrap="${wrap}"`, `data-float="${PLACE}"`, 'data-kept-fragment="f1"', 'width="113.39"']) expect(html).toContain(attribute);
        }
        expect(editorOf(`<p>${picture('data-kept-fragment="f1"')}</p>`).getHTML(), 'one that was put into the line').toMatch(/^(?!.*data-(wrap|float)).*data-kept-fragment="f1"/);
        expect(editorOf(`<p>${picture('data-wrap="moon"')}</p>`).getHTML()).not.toContain('data-');
    });

    it('keeps it through a new size and other words', () => {
        const editor = editorOf(`<p>Text ${placed('f1')}</p>`);
        editor.chain().setNodeSelection(at(editor)).updateAttributes('image', { width: 60, height: 60, alt: 'A dot' }).run();
        expect(said(editor)).toEqual([['square', PLACE, 'f1']]);
    });

    it('a copy is a picture of its own, before the first or behind it, and one undo takes it out', () => {
        for (const place of [1, 0]) {
            const editor = editorOf(`<p>Text ${placed('f1')} goes on</p>`);
            paste(editor, take(editor, 'copy'), place === 1 ? 1 : end(editor));
            const copy = ['square', PLACE, null], first = ['square', PLACE, 'f1'];
            expect(said(editor)).toEqual(place === 1 ? [copy, first] : [first, copy]);
            expect(editor.getHTML()).not.toContain('@');
            editor.commands.undo();
            expect(said(editor)).toEqual([first]);
        }
    });

    it('one that is cut and put in elsewhere takes its drawing along, and the second time it is a copy', () => {
        const editor = editorOf(`<p>Text ${placed('f1')} goes on ${placed('f2')}</p>`);
        const held = take(editor, 'cut');
        expect(said(editor)).toEqual([['square', PLACE, 'f2']]);
        paste(editor, held, end(editor));
        expect(said(editor)).toEqual([['square', PLACE, 'f2'], ['square', PLACE, 'f1']]);
        paste(editor, held, 1);
        expect(said(editor)).toEqual([['square', PLACE, null], ['square', PLACE, 'f2'], ['square', PLACE, 'f1']]);
    });

    it('put in over itself it stays the one of the file', () => {
        const editor = editorOf(`<p>Text ${placed('f1')} goes on</p>`);
        const held = take(editor, 'copy');
        editor.commands.setNodeSelection(at(editor));
        editor.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: held, bubbles: true, cancelable: true }));
        expect(said(editor)).toEqual([['square', PLACE, 'f1']]);
    });

    it('one of another document arrives without its drawing, also where that name is free', async () => {
        const [one, other] = [editorOf(`<p>${placed('f1')}</p>`), editorOf(`<p>Text ${placed('f1')}</p>`)];
        take(other, 'cut');
        paste(other, take(one, 'copy'), 1);
        await picturesRead(other);
        expect(said(other)).toEqual([['square', PLACE, null]]);
    });

    it('without its drawing a wrap of the file\'s own is none', () => {
        const editor = editorOf(`<p>Text ${placed('f1', 'other')} goes on</p>`);
        paste(editor, take(editor, 'copy'), 1);
        expect(said(editor)).toEqual([[null, null, null], ['other', PLACE, 'f1']]);
    });
});

/** What a paste brings in is what the saved file has. */
describe('a picture that is pasted or dropped', () => {
    let editor: Editor;
    let leftOut: number[];
    let requested: string[];
    let stored: Blob | null;
    let tallest: number | null;
    /** Only a real browser makes pictures and knows what lies at a point. */
    const real = 'createImageBitmap' in window;

    beforeEach(() => {
        leftOut = [];
        requested = [];
        stored = null;
        tallest = null;
        const place = document.body.appendChild(document.createElement('div'));
        place.style.width = '600px';
        editor = new Editor({
            element: place, content: '<p>Before</p><p>After</p>',
            extensions: [Document, Paragraph, Text, UndoRedo, Link.configure({ openOnClick: false }), DocumentImageNode,
                createPictureIntake({ tallest: () => tallest, leftOut: (count) => leftOut.push(count), request: (address) => { requested.push(address); return Promise.resolve(stored); } })],
        });
        editor.commands.setTextSelection(7);
    });
    afterEach(() => { const place = editor.isDestroyed ? null : editor.view.dom.parentElement; editor.destroy(); place?.remove(); });

    const drawn = (type: string, width: number, height: number): string => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d')!.fillRect(0, 0, width / 2, height / 2);

        return canvas.toDataURL(type);
    };
    const file = (address: string, name = 'picture'): File => {
        const [head, bytes] = address.split(',');

        return new File([Uint8Array.from(atob(bytes), (one) => one.charCodeAt(0))], name, { type: /data:([^;]+)/.exec(head)![1] });
    };
    const holding = (data: Record<string, string>, files: readonly File[]): DataTransfer => {
        const transfer = new DataTransfer();
        for (const [type, value] of Object.entries(data)) transfer.setData(type, value);
        for (const one of files) transfer.items.add(one);

        return transfer;
    };
    const paste = (data: Record<string, string>, files: readonly File[] = []): void => {
        editor.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: holding(data, files), bubbles: true, cancelable: true }));
    };
    const read = (): Promise<void> => picturesRead(editor);
    const pictures = (): Record<string, unknown>[] => {
        const out: Record<string, unknown>[] = [];
        editor.state.doc.descendants((node) => { if (node.type.name === 'image') out.push({ ...node.attrs, links: node.marks.length }); });

        return out;
    };
    const sizes = (): unknown[] => pictures().map((one) => [one['width'], one['height']]);

    it('comes in as a PNG when a Word file does not take its kind, whatever it calls itself, in one undo step', async () => {
        const webp = drawn('image/webp', 40, 20);
        expect(webp).toContain('data:image/webp;base64,UklGR');
        paste({}, [file(webp)]);
        await read();
        expect(sizes()).toEqual([[30, 15]]);
        paste({ 'text/html': `<img src="${webp.replace('image/webp', 'image/png')}">` });
        await read();
        const all = pictures().map((one) => String(one['src']));
        expect(all).toHaveLength(2);
        for (const src of all) expect(src).toMatch(/^data:image\/png;base64,iVBORw0KGgo/);
        expect(leftOut).toEqual([]);
        editor.commands.undo();
        editor.commands.undo();
        expect(editor.getHTML()).toBe('<p>Before</p><p>After</p>');
    });

    it('comes in as it is when a Word file takes it', async () => {
        const jpeg = drawn('image/jpeg', 40, 20);
        paste({}, [file(jpeg)]);
        await read();
        expect(pictures().map((one) => one['src'])).toEqual([jpeg]);
    });

    /** A JPEG with the note a phone puts in it, after another part as phones write them. */
    const noted = (jpeg: string, orientation: number, little: boolean): string => {
        const bytes = atob(jpeg.split(',')[1]);
        const short = (value: number): string => String.fromCharCode(...(little ? [value & 255, value >> 8] : [value >> 8, value & 255]));
        const long = (value: number): string => (little ? short(value) + short(0) : short(0) + short(value));
        const field = (id: number, value: number): string => short(id) + short(3) + long(1) + short(value) + short(0);
        const exif = 'Exif\0\0' + (little ? 'II' : 'MM') + short(42) + long(8) + short(2) + field(0x0100, 7) + field(0x0112, orientation) + long(0);
        const part = (id: number, body: string): string => String.fromCharCode(0xff, id, (body.length + 2) >> 8, (body.length + 2) & 255) + body;

        return 'data:image/jpeg;base64,' + btoa(bytes.slice(0, 2) + part(0xe0, 'JFIF\0xxxxxxxxx') + part(0xe1, exif) + bytes.slice(2));
    };

    it('that only a note in it turns upright is stored upright, and one that needs no turning as it is', async () => {
        const jpeg = drawn('image/jpeg', 40, 20);
        expect([isTurned(jpeg), isTurned(drawn('image/png', 4, 4)), isTurned('data:image/jpeg;base64,/9j/')]).toEqual([false, false, false]);
        for (const little of [true, false]) {
            expect([1, 2, 6, 8, 9].map((one) => isTurned(noted(jpeg, one, little)))).toEqual([false, true, true, true, false]);
        }
        const upright = noted(jpeg, 1, true);
        const lying = noted(jpeg, 6, false);
        paste({}, [file(upright)]);
        await read();
        expect(pictures().map((one) => one['src'])).toEqual([upright]);
        editor.commands.setContent('<p>x</p>');
        paste({}, [file(lying)]);
        await read();
        const [picture] = pictures();
        expect(String(picture['src'])).toMatch(/^data:image\/jpeg;base64,\/9j\//);
        expect(isTurned(String(picture['src']))).toBe(false);
        if (!real) return;
        expect(sizes(), 'a browser shows it upright').toEqual([[15, 30]]);
        const shown = new Image();
        shown.src = String(picture['src']);
        await shown.decode();
        expect([shown.naturalWidth, shown.naturalHeight]).toEqual([20, 40]);
    });

    it('from a file stored here is asked for as the person signed in, and is no address any more', async () => {
        const address = '/api/v1/vfs/files/preview?path=%2Fa.png';
        const there = `<p data-pm-slice="1 1 []">see <img src="${location.origin}${address}" data-out-of-reach="true" width="90" height="45"></p>`;
        stored = file(drawn('image/png', 40, 20));
        paste({ 'text/html': there });
        await read();
        expect([requested, leftOut, sizes()]).toEqual([[location.origin + address], [], [[90, 45]]]);
        expect([String(pictures()[0]['src']).slice(0, 15), pictures()[0]['outOfReach']]).toEqual(['data:image/png;', false]);
        for (const answer of [null, new Blob(['<p>no</p>'], { type: 'text/html' })]) {
            editor.commands.setContent('<p>x</p>');
            leftOut.length = 0;
            stored = answer;
            paste({ 'text/html': there });
            await read();
            expect([pictures(), leftOut]).toEqual([[], [1]]);
        }
    });

    const LIBRARY = '/api/v1/vfs/files/preview?path=%2Fmedia%2Fa.webp';

    it('chosen from a library comes in as its bytes behind the selection, which stays, in one undo step', async () => {
        stored = file(drawn('image/webp', 40, 20));
        editor.commands.setTextSelection({ from: 1, to: 7 });
        expect(editor.can().insertPicture(LIBRARY)).toBe(true);
        expect(requested, 'asking whether it can go in reads nothing').toEqual([]);
        expect(editor.chain().focus().insertPicture(LIBRARY, 'A cat').run()).toBe(true);
        await read();
        expect([requested, leftOut, sizes()]).toEqual([[location.origin + LIBRARY], [], [[30, 15]]]);
        expect([String(pictures()[0]['src']).slice(0, 15), pictures()[0]['alt']]).toEqual(['data:image/png;', 'A cat']);
        expect([editor.getText(), editor.state.doc.childCount]).toEqual(['Before\n\nAfter', 2]);

        // With a picture selected, the new one stands behind it; much later, so that it is a step of its own.
        await new Promise((resolve) => setTimeout(resolve, 600));
        editor.commands.setNodeSelection(7);
        editor.commands.insertPicture(LIBRARY, 'A dog');
        await read();
        expect(pictures().map((one) => one['alt'])).toEqual(['A cat', 'A dog']);
        editor.commands.undo();
        expect(pictures().map((one) => one['alt'])).toEqual(['A cat']);
        editor.commands.undo();
        expect([pictures(), editor.getText()]).toEqual([[], 'Before\n\nAfter']);

        // With a whole paragraph selected, it stands in the next one.
        editor.commands.setNodeSelection(0);
        editor.commands.insertPicture(LIBRARY);
        await read();
        expect([editor.getText(), editor.state.doc.child(1).firstChild?.type.name]).toEqual(['Before\n\nAfter', 'image']);
    });

    it('chosen from a library stands where it was asked for when somebody types on, and is said when it cannot be had', async () => {
        stored = file(drawn('image/png', 4, 4));
        editor.commands.insertPicture(LIBRARY);
        editor.commands.insertContentAt(1, 'Long ');
        await read();
        expect([editor.state.doc.child(0).childCount, editor.state.doc.child(0).textContent]).toEqual([2, 'Long Before']);
        const before = editor.getHTML();
        for (const answer of [null, new Blob(['<p>no</p>'], { type: 'text/html' })]) {
            stored = answer;
            leftOut.length = 0;
            editor.commands.insertPicture(LIBRARY);
            await read();
            expect([leftOut, editor.getHTML()]).toEqual([[1], before]);
        }
        editor.setEditable(false);
        requested.length = 0;
        expect(editor.commands.insertPicture(LIBRARY)).toBe(false);
        await read();
        expect(requested).toEqual([]);
    });

    it('chosen from a library is read although a picture of the same address was copied here', async () => {
        editor.commands.setContent(`<p>x<img src="${LIBRARY}" data-out-of-reach="true" width="90" height="45"></p>`);
        editor.commands.selectAll();
        editor.view.dom.dispatchEvent(new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true }));
        stored = file(drawn('image/png', 4, 4));
        editor.commands.insertPicture(LIBRARY);
        await read();
        expect(requested).toEqual([location.origin + LIBRARY]);
        expect(pictures().map((one) => String(one['src']).slice(0, 15))).toEqual([LIBRARY.slice(0, 15), 'data:image/png;']);
    });

    it('takes the sign-in to no other address, however it is written', async () => {
        stored = file(drawn('image/png', 4, 4));
        const here = location.origin;
        for (const address of [
            `${here}//other.example.test/vfs/files/preview?path=/a.png`, `${here}//other.example.test/api/v1/vfs/files/preview`,
            `${here}/\\other.example.test/api/v1/vfs/files/preview`, `${here}/x/..//other.example.test/api/v1/vfs/files/preview`,
            '//other.example.test/api/v1/vfs/files/preview', 'https://other.example.test/api/v1/vfs/files/preview',
            `${here}/any/other/vfs/files/preview`, `${here}/other/api/v1/vfs/files/preview`, `${here}/api/v1/vfs/files/preview/more`,
        ]) {
            paste({ 'text/html': `<p data-pm-slice="1 1 []"><img src="${address}"></p>` });
            await read();
            expect(requested, address).toEqual([]);
        }
    });

    it('gives its place to an address pasted over it, as to any words', () => {
        for (const words of ['https://example.test/a', 'some words']) {
            editor.commands.setContent(`<p>Before<img src="${drawn('image/png', 4, 4)}"></p>`);
            editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 7)));
            paste({ 'text/plain': words });
            expect([pictures(), editor.getText()]).toEqual([[], `Before${words}`]);
        }
    });

    it('comes in among the words around it, a drawing as well', async () => {
        const drawing = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="red"/></svg>');
        paste({ 'text/html': `<p>one <b>two</b> <img src="${drawing}" alt="A drawing"> three</p>` });
        await read();
        expect(editor.getText()).toContain('one two  three');
        expect([sizes(), pictures()[0]['alt'], leftOut]).toEqual([[[60, 30]], 'A drawing', []]);
        expect(String(pictures()[0]['src'])).toMatch(/^data:image\/png/);
    });

    it('does not come in when it is only an address, which is said and never asked', async () => {
        let asked = 0;
        const Own = window.Image;
        window.Image = function () { asked += 1; return new Own(); } as unknown as typeof Image;
        try {
            paste({ 'text/html': '<p>one <img src="https://example.test/a.png"> two <img src="file:///C:/clip_image001.png"></p>' });
            await read();
            expect(editor.getText()).toContain('one  two');
            editor.commands.selectAll();
            paste({ 'text/html': '<img src="https://example.test/a.png">' });
            await read();
        } finally {
            window.Image = Own;
        }
        expect([pictures(), leftOut, asked]).toEqual([[], [2, 1], 0]);
        expect(editor.getText(), 'what was selected is not taken away for nothing').toContain('one  two');
    });

    it('is taken from the file beside its address when it was copied by itself', async () => {
        const png = drawn('image/png', 40, 20);
        paste({ 'text/html': '<meta charset="utf-8"><img src="https://example.test/a.png" alt="A cat">' }, [file(png)]);
        await read();
        expect([pictures().map((one) => [one['src'], one['alt']]), leftOut]).toEqual([[[png, 'A cat']], []]);
    });

    it('leaves words that come with a picture of themselves as words, and takes a file by its picture and not its name', async () => {
        const png = file(drawn('image/png', 40, 20), 'my cat.png');
        paste({ 'text/html': '<p>cells</p>', 'text/plain': 'cells' }, [png]);
        paste({ 'text/plain': 'cells too' }, [png]);
        await read();
        expect([pictures(), editor.getText()]).toEqual([[], expect.stringContaining('cellscells too')]);
        paste({ 'text/plain': '/home/me/my cat.png' }, [png]);
        await read();
        expect([sizes(), editor.getText().includes('/home')]).toEqual([[[30, 15]], false]);
    });

    it('goes back in as it was when it was cut here, also one that cannot be read', async () => {
        const kept = '<img src="/api/v1/vfs/files/preview?path=/a.png" alt="Ours" width="90" height="45" data-out-of-reach="">';
        editor.commands.setContent(`<p>Before${kept}</p><p>After</p>`);
        const before = pictures();
        editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 7)));
        const clipboard = new DataTransfer();
        editor.view.dom.dispatchEvent(new ClipboardEvent('cut', { clipboardData: clipboard, bubbles: true, cancelable: true }));
        expect(pictures()).toEqual([]);
        paste({ 'text/html': clipboard.getData('text/html') });
        expect([pictures(), leftOut]).toEqual([before, []]);
    });

    it('is as large as it was shown, and never larger than the page', async () => {
        const png = drawn('image/png', 1600, 400);
        const shown = `<img src="${png}" width="200" height="50">`;
        paste({ 'text/html': `<p>${shown}</p>` });
        await read();
        expect(sizes(), 'a page counts in pixels').toEqual([[150, 37.5]]);
        editor.commands.setContent('<p>x</p>');
        paste({ 'text/html': `<p data-pm-slice="1 1 []">${shown}<img src="${png}" width="100"></p>` });
        await read();
        expect(sizes(), 'an editor like this one in points').toEqual([[200, 50], [100, 25]]);
        editor.commands.setContent('<p>x</p>');
        tallest = 90;
        paste({}, [file(png)]);
        await read();
        const [[width, height]] = sizes() as [[number, number]];
        expect(height).toBe(90);
        expect(width).toBe(360);
        if (!real) return;
        editor.commands.setContent('<p>x</p>');
        tallest = null;
        paste({}, [file(png)]);
        await read();
        expect(sizes()).toEqual([[450, 112.5]]);
    });

    it('goes where it was pasted when somebody types on meanwhile', async () => {
        paste({}, [file(drawn('image/webp', 40, 20))]);
        editor.commands.insertContentAt(1, 'And ');
        editor.commands.insertContentAt(13, 'later ');
        await read();
        expect(editor.getHTML()).toMatch(/^<p>And Before<img [^>]*><\/p><p>later After<\/p>$/);
    });

    it('that cannot be read is said, and so is one that comes too late', async () => {
        paste({}, [new File(['no picture'], 'a.heic', { type: 'image/heic' })]);
        await read();
        expect([pictures(), leftOut]).toEqual([[], [1]]);
        paste({}, [file(drawn('image/webp', 40, 20))]);
        editor.setEditable(false);
        await read();
        expect([pictures(), leftOut]).toEqual([[], [1, 1]]);
        editor.setEditable(true);
        paste({}, [file(drawn('image/webp', 40, 20))]);
        const place = editor.view.dom.parentElement;
        editor.destroy();
        place?.remove();
        // With the editor its list is gone: only time can show that nothing comes.
        await new Promise((resolve) => setTimeout(resolve, 250));
        expect(leftOut).toEqual([1, 1]);
    });

    /** Where each picture leads, as the document is given back. */
    const leads = (): (string | null)[] => Array.from(new DOMParser().parseFromString(editor.getHTML(), 'text/html').querySelectorAll('img'))
        .map((one) => one.closest('a')?.getAttribute('href') ?? null);

    it('keeps the link it comes with, among words or by itself, and through a new size', async () => {
        const png = drawn('image/png', 40, 20);
        editor.commands.setContent(`<p><a href="https://example.test/a"><img src="${png}" width="30" height="15"></a> and <img src="${png}" width="8" height="4"></p>`);
        expect(leads()).toEqual(['https://example.test/a', null]);
        editor.chain().setNodeSelection(1).updateAttributes('image', { width: 60, height: 30 }).run();
        expect([leads(), sizes()]).toEqual([['https://example.test/a', null], [[60, 30], [8, 4]]]);

        editor.commands.setContent('<p>Before</p><p>After</p>');
        editor.commands.setTextSelection(7);
        paste({ 'text/html': `<p>see <a href="https://example.test/b">this <img src="${png}"> one</a></p>` });
        await read();
        expect([leads(), leftOut]).toEqual([['https://example.test/b'], []]);
        paste({ 'text/html': `<a href="https://example.test/c"><img src="https://example.test/c.png"></a>` }, [file(png)]);
        await read();
        expect(leads().sort()).toEqual(['https://example.test/b', 'https://example.test/c']);
    });

    it('takes a link put on it or over the words around it, another one, and none; and no address the rule refuses', () => {
        editor.commands.setContent(`<p>one<img src="${drawn('image/png', 4, 4)}">two</p>`);
        editor.chain().setNodeSelection(4).setLink({ href: 'https://example.test/a' }).run();
        expect([leads(), editor.getHTML().match(/<a /g)!.length]).toEqual([['https://example.test/a'], 1]);
        editor.chain().selectAll().setLink({ href: 'https://example.test/all' }).run();
        expect(leads()).toEqual(['https://example.test/all']);
        editor.chain().setNodeSelection(4).unsetLink().run();
        expect(leads()).toEqual([null]);
        editor.commands.setContent(`<p><a href="javascript:run()"><img src="${drawn('image/png', 4, 4)}"></a></p>`);
        expect([leads(), editor.getHTML().includes('javascript')]).toEqual([[null], false]);
    });

    it.runIf(real)('goes to where it is dropped, and a photograph too large as a PNG becomes a JPEG', async () => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 900;
        const paper = canvas.getContext('2d')!;
        const noise = paper.createImageData(900, 900);
        for (let at = 0; at < noise.data.length; at++) noise.data[at] = at % 4 === 3 ? 255 : Math.random() * 256;
        paper.putImageData(noise, 0, 0);
        const drop = (address: string): void => {
            const at = editor.view.coordsAtPos(editor.state.doc.content.size - 1);
            const event = new DragEvent('drop', { dataTransfer: holding({}, [file(address)]), clientX: at.left + 30, clientY: (at.top + at.bottom) / 2, bubbles: true, cancelable: true });
            editor.view.dom.dispatchEvent(event);
            expect(event.defaultPrevented, 'a browser would open the file instead').toBe(true);
        };
        drop(canvas.toDataURL('image/webp', 1));
        await read();
        expect(editor.getHTML()).toMatch(/^<p>Before<\/p><p>After<img src="data:image\/jpeg/);
        editor.commands.setContent('<p>Before</p><p>After</p>');
        noise.data[3] = 100;
        paper.putImageData(noise, 0, 0);
        drop(canvas.toDataURL('image/webp', 1));
        await read();
        expect(editor.getHTML(), 'what shows through stays so').toContain('<img src="data:image/png');
    });

    it('has a frame with words where the person may not see it, and is saved as it came', () => {
        const kept = '<img src="/api/v1/vfs/files/preview?path=/a.png" alt="Ours" data-out-of-reach="true">';
        editor.commands.setContent(`<p>${kept}</p>`);
        const frame = editor.view.dom.querySelector<HTMLImageElement>('.cms-picture img')!;
        expect([frame.alt, frame.hasAttribute('src'), frame.style.width, frame.style.height]).toEqual(['This picture is not available to you.', false, '180pt', '90pt']);
        expect(editor.getHTML()).toContain('src="/api/v1/vfs/files/preview?path=/a.png" alt="Ours"');
        expect(editor.getHTML()).toContain('data-out-of-reach');
        expect(editor.getHTML()).not.toContain('width');
    });
});
