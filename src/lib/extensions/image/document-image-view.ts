import { ResizableNodeView, type NodeViewRenderer } from '@tiptap/core';
import type { Node } from '@tiptap/pm/model';

const POINTS_PER_PIXEL = 0.75;
/** No picture is made smaller by hand than this, in pixels: its corners could not be caught again. */
const SMALLEST = 16;

/** What stands where a picture is that this person may not see, and its size in points when the document names none. */
const OUT_OF_REACH = 'This picture is not available to you.';
const FRAME = [180, 90] as const;

/** To a tenth of a point, as a document states a size. */
const points = (pixels: number): number => Math.round(pixels * POINTS_PER_PIXEL * 10) / 10;

/**
 * A document's picture as it lies on the paper. Its size is stated in points and drawn in points, so it takes the part
 * of the page it takes in print. While it is selected, its two lower corners make it larger or smaller in proportion:
 * never wider than the text around it, unless it already is, and by as much as the pointer moves on a zoomed page too.
 */
export const documentImageView: NodeViewRenderer = ({ node, getPos, editor }) => {
    const picture = document.createElement('img');
    let grabbed = { width: 0, height: 0, zoom: 1, room: 0 };
    let resized: { readonly width: number; readonly height: number } | null = null;

    const paint = (width: number | null, height: number | null): void => {
        picture.style.width = width === null ? '' : `${width}pt`;
        picture.style.height = height === null ? '' : `${height}pt`;
    };
    const draw = ({ attrs }: Node): void => {
        for (const name of ['src', 'alt', 'title'] as const) {
            const value = attrs[name] as string | null;
            if (value === null) picture.removeAttribute(name);
            else if (picture.getAttribute(name) !== value) picture.setAttribute(name, value);
        }
        const outOfReach = attrs['outOfReach'] === true;
        picture.classList.toggle('cms-picture__out-of-reach', outOfReach);
        // Asked for, it would only fail: the words stand where the browser draws those of a picture without an address.
        if (outOfReach) {
            picture.removeAttribute('src');
            picture.alt = OUT_OF_REACH;
        }
        const [width, height] = outOfReach ? FRAME : [null, null];
        paint((attrs['width'] as number | null) ?? width, (attrs['height'] as number | null) ?? height);
    };

    const view = new ResizableNodeView({
        element: picture,
        node,
        editor,
        getPos,
        onResize: (wanted) => {
            const widest = Math.max(grabbed.width, grabbed.room);
            const width = Math.min(widest, Math.max(SMALLEST, grabbed.width + (wanted - grabbed.width) / grabbed.zoom));
            resized = { width: points(width), height: points((width * grabbed.height) / grabbed.width) };
            paint(resized.width, resized.height);
        },
        onCommit: () => {
            const at = getPos();
            const size = resized;
            resized = null;
            if (size === null || at === undefined) return;
            // Let go where it was taken: nothing was changed, so nothing is written and there is nothing to undo.
            if (Math.abs(size.width - points(grabbed.width)) < 0.1) {
                draw(view.node);
                return;
            }
            // Selected again after the change, so its corners can be pulled once more.
            editor.chain().setNodeSelection(at).updateAttributes(node.type.name, size).setNodeSelection(at).run();
        },
        onUpdate: (next) => {
            if (next.type !== node.type) return false;
            draw(next);
            return true;
        },
        options: {
            directions: ['bottom-left', 'bottom-right'],
            preserveAspectRatio: true,
            className: { container: 'cms-picture', wrapper: 'cms-picture__frame', handle: '', resizing: 'cms-picture--resizing' },
            createCustomHandle: (corner) => {
                const handle = document.createElement('span');
                handle.className = `cms-picture__corner cms-picture__corner--${corner}`;
                handle.addEventListener('mousedown', () => {
                    const width = picture.offsetWidth;
                    grabbed = {
                        width,
                        height: picture.offsetHeight,
                        zoom: picture.getBoundingClientRect().width / width || 1,
                        room: view.dom.parentElement?.clientWidth ?? width,
                    };
                });
                // A finger selects the picture; it has no way to let go of a corner.
                handle.addEventListener('touchstart', (event) => event.stopImmediatePropagation());
                return handle;
            },
        },
    });
    draw(node);
    return view;
};
