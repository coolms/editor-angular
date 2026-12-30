import { Plugin, type EditorState } from '@tiptap/pm/state';
import { CellSelection, TableMap } from '@tiptap/pm/tables';
import type { EditorView } from '@tiptap/pm/view';
import { isFloatingTable } from './table-float-plugin';
import {
    aboveFloats, allCellsOf, cellsOf, columnAt, columnEdges, columnRoom, moveBlock, moveColumnLine, moveRowLine, placeAt, rowAt, standing, tableAt, tableNear, tableOfSelection, textTop,
    type DrawnTable, type TablePlace,
} from './table-places';

/** The handle at the corner of a table, in pixels of the screen, and how far a press may stray and still be a click. */
const HANDLE = { size: 18, gap: 4, stray: 4 } as const;
/** Near the upper and lower edge of the pane, while something is dragged, the pane scrolls. */
const EDGE = { near: 32, stepPx: 10 } as const;

/** What the handle says and shows: the arrows that promise a move only where a drag moves the table. */
const HANDLE_MOVES = { says: 'Click to select, drag to move', icon: 'bi bi-arrows-move' } as const;
const HANDLE_SELECTS = { says: 'Select the table', icon: 'bi bi-table' } as const;

/** What follows the pointer from a press to its release: `end` is told whether it was let go, or taken back with Escape. */
interface Follow {
    readonly move: (x: number, y: number) => void;
    readonly end: (done: boolean) => void;
}

/**
 * A table in the hand, as in Word. Left of a row and above a column the pointer is an arrow: a press selects it, a drag several.
 * On a line between two of them it moves the line. The handle at the corner selects the whole table and, for a table in the
 * flow of the text, moves it: a line shows where it will stand. Everything is done when the button is let go; until then only
 * a line is drawn, so the pages are not laid out at every step of a hand.
 */
class TableHands {
    private readonly layer = document.createElement('div');
    private readonly guide = document.createElement('div');
    private readonly handle = document.createElement('button');
    private readonly icon = document.createElement('i');
    /** Where the table of the handle begins; null while no handle is shown. */
    private shown: number | null = null;
    private stop: (() => void) | null = null;
    /** Whether the last press was a finger: what it taps near a line is the text of the cell. */
    private finger = false;
    /** What the text stands in: a table that begins at its edge is taken from beside it. */
    private readonly room: HTMLElement;
    /** The page is drawn larger or smaller, or it grew: the handle goes with its table. */
    private readonly resized = new ResizeObserver(() => { if (this.stop === null) this.place(); });

    constructor(private readonly view: EditorView) {
        this.layer.className = 'cms-table-hands';
        this.guide.className = 'cms-table-hands__guide';
        this.guide.hidden = true;
        this.handle.type = 'button';
        this.handle.tabIndex = -1;
        this.handle.className = 'cms-table-hands__handle';
        this.handle.hidden = true;
        this.icon.setAttribute('aria-hidden', 'true');
        this.handle.append(this.icon);
        // The press of a mouse would take the focus, and with it the selection, from the text.
        this.handle.addEventListener('mousedown', (event) => event.preventDefault());
        this.handle.addEventListener('pointerdown', (event) => this.pressHandle(event));
        this.layer.append(this.guide, this.handle);
        this.room = view.dom.parentElement ?? view.dom;
        this.room.appendChild(this.layer);
        this.room.addEventListener('pointerdown', this.pressedBy);
        this.room.addEventListener('mousemove', this.beside);
        this.room.addEventListener('mousedown', this.beside);
        this.room.addEventListener('mouseleave', this.leave);
        this.resized.observe(this.room);
    }

    destroy(): void {
        this.stop?.();
        this.resized.disconnect();
        this.point(null);
        this.room.removeEventListener('pointerdown', this.pressedBy);
        this.room.removeEventListener('mousemove', this.beside);
        this.room.removeEventListener('mousedown', this.beside);
        this.room.removeEventListener('mouseleave', this.leave);
        this.layer.remove();
    }

    /** After every change: the handle stays with its table, and on a touch screen it stands at the table the caret is in. */
    update(view: EditorView, before: EditorState): void {
        if (this.stop !== null && before.doc !== view.state.doc) this.stop();
        if (this.touch() || before.doc !== view.state.doc) this.place();
    }

    /** Where nothing hovers, the handle stands at the table the caret is in; a mouse finds it anew with its next move. */
    private place(): void {
        this.show(this.touch() && this.view.editable ? tableOfSelection(this.view) : null);
    }

    private touch(): boolean {
        return window.matchMedia('(pointer: coarse)').matches;
    }

    /** What pressed: told before the browser makes a mouse of a finger. */
    private readonly pressedBy = (event: PointerEvent): void => {
        this.finger = event.pointerType === 'touch';
    };

    /** The same mouse where the text has no room of its own beside it, as in an editor without pages; what else stands there has a press of its own. */
    private readonly beside = (event: MouseEvent): void => {
        if (event.target !== this.room) return;
        if (event.type === 'mousemove') this.hover(event);
        else this.press(event);
    };

    /** The pointer moved, with nothing in the hand. */
    hover(event: MouseEvent): void {
        if (this.stop !== null) return;
        const free = this.view.editable && event.buttons === 0;
        this.point(free ? placeAt(this.view, event.target, event.clientX, event.clientY)?.kind ?? null : null);
        if (free) this.show(tableNear(this.view, event.target, event.clientX, event.clientY, HANDLE.size + 2 * HANDLE.gap));
    }

    /** A press on a row, a column or a line; false leaves it to the text. */
    press(event: MouseEvent): boolean {
        if (!this.view.editable || this.finger || event.button !== 0 || event.ctrlKey || event.metaKey) return false;
        const place = placeAt(this.view, event.target, event.clientX, event.clientY);
        if (place === null) return false;
        event.preventDefault();
        this.view.focus();
        if (place.kind === 'row' || place.kind === 'column') this.selectFrom(place, place.kind, event);
        else this.dragLine(place, event);
        return true;
    }

    private readonly leave = (): void => {
        if (this.stop !== null) return;
        this.point(null);
        this.place();
    };

    /** What the pointer looks like over the text: the styles name one for each kind. */
    private point(kind: TablePlace['kind'] | 'table' | null): void {
        if (kind === null) delete this.room.dataset['tablePointer'];
        else this.room.dataset['tablePointer'] = kind;
    }

    private selectFrom(place: TablePlace, what: 'row' | 'column', event: MouseEvent): void {
        const { pos } = place.table;
        const select = (from: number, to: number): void => {
            const selection = cellsOf(this.view.state.doc, pos, what, from, to);
            if (!this.view.state.selection.eq(selection)) this.view.dispatch(this.view.state.tr.setSelection(selection));
        };
        const from = event.shiftKey ? this.selectedFrom(pos, what) ?? place.index : place.index;
        select(from, place.index);
        this.follow({
            move: (x, y) => {
                const table = tableAt(this.view, pos);
                if (table !== null) select(from, what === 'row' ? rowAt(this.view, table, y) : columnAt(this.view, table, x));
            },
            end: () => undefined,
        });
    }

    /** Where the selection of this table began, for a press with Shift. */
    private selectedFrom(pos: number, what: 'row' | 'column'): number | null {
        const { selection } = this.view.state;
        if (!(selection instanceof CellSelection) || selection.$anchorCell.before(-1) !== pos) return null;
        const box = TableMap.get(selection.$anchorCell.node(-1)).findCell(selection.$anchorCell.pos - pos - 1);
        return what === 'row' ? box.top : box.left;
    }

    /** How large the page is drawn. */
    private scale(): number {
        return this.view.dom.getBoundingClientRect().width / this.view.dom.offsetWidth || 1;
    }

    private dragLine(place: TablePlace, event: MouseEvent): void {
        const { table, index } = place, scale = this.scale(), whole = standing(this.view, table);
        const across = place.kind === 'column-line';
        const edges = columnEdges(this.view, table);
        const drawn = edges.slice(1).map((right, i) => (right - edges[i]) / scale);
        const row = across ? null : this.view.nodeDOM(this.rowPos(table, index));
        const box = row instanceof HTMLElement ? row.getBoundingClientRect() : null;
        if (!across && box === null) return;
        const { least, most } = across ? columnRoom(drawn, index) : { least: 4 - box!.height / scale, most: Number.POSITIVE_INFINITY };
        // Counted on the page and not on the screen: the pane may be scrolled on the way.
        const start = this.layer.getBoundingClientRect();
        let by = 0;
        const show = (): void => {
            if (across) this.draw({ left: edges[index + 1] + by * scale, top: whole.top, width: 0, height: whole.height }, start);
            else this.draw({ left: whole.left, top: box!.bottom + by * scale, width: whole.width, height: 0 }, start);
        };
        show();
        this.follow({
            move: (x, y) => {
                const now = this.layer.getBoundingClientRect();
                const way = across ? x - now.left - (event.clientX - start.left) : y - now.top - (event.clientY - start.top);
                by = Math.min(most, Math.max(least, way / scale));
                show();
            },
            end: (done) => {
                if (!done || Math.abs(by * scale) < 1) return;
                const { tr } = this.view.state;
                const all = this.forDocument();
                if (across) moveColumnLine(tr, table.pos, index, by, drawn, all);
                else moveRowLine(tr, table.pos, index, box!.height / scale + by);
                if (tr.docChanged) this.view.dispatch(tr);
            },
        });
    }

    /** Whether a document is edited, whose columns all state their widths; in page content a table fills the room it has. */
    private forDocument(): boolean {
        return this.view.state.schema.nodes['paragraph']?.spec.attrs?.['ownIndent'] !== undefined;
    }

    private rowPos(table: DrawnTable, index: number): number {
        let pos = table.pos + 1;
        for (let i = 0; i < index; i++) pos += table.node.child(i).nodeSize;
        return pos;
    }

    private pressHandle(event: PointerEvent): void {
        if (event.button !== 0 || this.shown === null || !this.view.editable) return;
        event.preventDefault();
        const pos = this.shown, moves = this.moves(pos);
        let to: number | null = null, away = false;
        this.follow({
            move: (x, y) => {
                away ||= Math.hypot(x - event.clientX, y - event.clientY) > HANDLE.stray;
                if (!away || !moves) return;
                this.point('table');
                const place = this.landing(pos, y);
                to = place?.pos ?? null;
                if (place === null) this.guide.hidden = true;
                else this.draw({ left: place.left, top: place.y, width: place.width, height: 0 });
            },
            end: (done) => {
                if (!done) return;
                const { state } = this.view;
                const tr = away && moves ? (to === null ? null : moveBlock(state, pos, to)) : state.tr.setSelection(allCellsOf(state.doc, pos));
                if (tr !== null) this.view.dispatch(tr);
                this.view.focus();
                if (!away) this.show(tableAt(this.view, pos));
            },
        });
    }

    /** A table in the flow of the text can be moved by its handle; one that floats has its place from its file. */
    private moves(pos: number): boolean {
        const { doc } = this.view.state, table = doc.nodeAt(pos);
        return table !== null && doc.resolve(pos).depth === 0 && !isFloatingTable(table);
    }

    /** Between which blocks of the text something let go at this height would stand: the nearest edge of a block, its floating tables with it. */
    private landing(moved: number, y: number): { pos: number; y: number; left: number; width: number } | null {
        let best: { pos: number; y: number } | null = null;
        const { doc } = this.view.state;
        doc.forEach((node, offset) => {
            const block = this.view.nodeDOM(offset);
            if (!(block instanceof HTMLElement) || isFloatingTable(node)) return;
            const box = block.getBoundingClientRect(), table = tableAt(this.view, offset);
            const top = table === null ? textTop(block) : Math.max(box.top, standing(this.view, table).top);
            for (const edge of [{ pos: aboveFloats(doc, offset), y: top }, { pos: offset + node.nodeSize, y: box.bottom }]) {
                if (best === null || Math.abs(edge.y - y) < Math.abs(best.y - y)) best = edge;
            }
        });
        const found = best as { pos: number; y: number } | null;
        const own = doc.nodeAt(moved)?.nodeSize ?? 0;
        if (found === null || (found.pos >= aboveFloats(doc, moved) && found.pos <= moved + own)) return null;
        const page = this.view.dom.getBoundingClientRect(), look = getComputedStyle(this.view.dom), scale = this.scale();
        const left = page.left + Number.parseFloat(look.paddingLeft) * scale;
        return { ...found, left, width: page.right - Number.parseFloat(look.paddingRight) * scale - left };
    }

    /** Follows the pointer until the button is let go or Escape takes it back. */
    private follow(what: Follow): void {
        this.stop?.();
        this.show(null);
        const pane = this.pane();
        let last: { x: number; y: number } | null = null, frame = 0;
        const step = (): void => {
            frame = 0;
            if (pane === null || last === null) return;
            const box = pane.getBoundingClientRect(), before = pane.scrollTop;
            const by = last.y < box.top + EDGE.near ? -EDGE.stepPx : last.y > box.bottom - EDGE.near ? EDGE.stepPx : 0;
            if (by === 0) return;
            pane.scrollTop += by;
            if (pane.scrollTop === before) return;
            what.move(last.x, last.y);
            frame = requestAnimationFrame(step);
        };
        const move = (event: PointerEvent): void => {
            // Let go where nobody told the page of it, as over another window.
            if (event.buttons === 0) return finish(true);
            last = { x: event.clientX, y: event.clientY };
            what.move(last.x, last.y);
            if (frame === 0) frame = requestAnimationFrame(step);
        };
        const finish = (done: boolean): void => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', cancel);
            window.removeEventListener('keydown', key, true);
            cancelAnimationFrame(frame);
            this.guide.hidden = true;
            this.point(null);
            this.stop = null;
            what.end(done);
        };
        const up = (): void => finish(true), cancel = (): void => finish(false);
        const key = (event: KeyboardEvent): void => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            finish(false);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', cancel);
        window.addEventListener('keydown', key, true);
        this.stop = cancel;
    }

    /** What scrolls around the page, if anything does. */
    private pane(): HTMLElement | null {
        for (let at = this.view.dom.parentElement; at !== null; at = at.parentElement) {
            if (/auto|scroll/.test(getComputedStyle(at).overflowY) && at.scrollHeight > at.clientHeight) return at;
        }
        return null;
    }

    /** A line on the page, given in pixels of the screen as they were when the page stood at `from`. */
    private draw(line: { left: number; top: number; width: number; height: number }, from: DOMRect = this.layer.getBoundingClientRect()): void {
        this.guide.hidden = false;
        this.guide.style.cssText = `left: ${line.left - from.left}px; top: ${line.top - from.top}px; width: ${line.width}px; height: ${line.height}px`;
        this.guide.dataset['way'] = line.width === 0 ? 'down' : 'across';
    }

    private show(table: DrawnTable | null): void {
        this.shown = table?.pos ?? null;
        this.handle.hidden = table === null;
        if (table === null) return;
        const box = standing(this.view, table), from = this.layer.getBoundingClientRect();
        const beside = HANDLE.size + HANDLE.gap;
        this.handle.style.left = `${Math.max(0, box.left - from.left - beside)}px`;
        this.handle.style.top = `${Math.max(0, box.top - from.top - beside)}px`;
        const moves = this.moves(table.pos), { says, icon } = moves ? HANDLE_MOVES : HANDLE_SELECTS;
        if (this.handle.title === says) return;
        this.icon.className = icon;
        this.handle.title = says;
        this.handle.setAttribute('aria-label', says);
        this.handle.toggleAttribute('data-moves', moves);
    }
}

export function tableHandsPlugin(): Plugin {
    let hands: TableHands | null = null;
    return new Plugin({
        view: (view) => {
            const mine = new TableHands(view);
            hands = mine;
            return {
                update: (now, before) => mine.update(now, before),
                destroy: () => { mine.destroy(); if (hands === mine) hands = null; },
            };
        },
        props: {
            handleDOMEvents: {
                mousemove: (_view, event) => { hands?.hover(event); return false; },
                mousedown: (_view, event) => hands?.press(event) ?? false,
            },
        },
    });
}
