import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { UndoRedo } from '@tiptap/extensions';
import { DocumentImageNode } from './document-image-node';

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
