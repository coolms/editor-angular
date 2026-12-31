import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { Editor } from '@tiptap/core';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { CoolmsEditorComponent } from '../../editor.component';
import { EDITOR_MANIFEST_PROVIDER, type EditorToolbarNodeManifest } from '../../editor.types';
import { provideCoolmsEditor } from '../../providers/provide-coolms-editor';
import { TABLE_MENU_GROUPS, runTableCommand, setRowHeight } from './table-commands';
import { allCellsOf, cellsOf } from './table-places';

/**
 * While the caret is in a table, the table tools are a row under the editor's toolbar, inside the editor: they neither
 * cover the toolbar nor scroll away with the page, and nothing floats in an overlay.
 */
describe('the table tools are a row under the toolbar', () => {
    const TABLE: EditorToolbarNodeManifest = {
        id:           'block:table',
        group:        'block',
        priority:     60,
        icon:         'table',
        label:        'editor.block.table',
        actionType:   'tiptap.insertTable',
        actionParams: {},
        extensions:   ['table', 'tableRow', 'tableHeader', 'tableCell', 'tableControls'],
        stateKeys:    ['table'],
    };
    const DOC = '<p>Before</p><table><tbody><tr><td><p>cell</p></td></tr></tbody></table><p>After</p>';

    let originalResizeObserver: typeof ResizeObserver;

    beforeEach(() => {
        originalResizeObserver = window.ResizeObserver;
        window.ResizeObserver = class {
            observe(): void { /* nothing to fit in a spec */ }
            unobserve(): void { /* nothing observed */ }
            disconnect(): void { /* nothing observed */ }
        } as unknown as typeof ResizeObserver;
        TestBed.configureTestingModule({
            providers: [
                provideCoolmsEditor(),
                { provide: EDITOR_MANIFEST_PROVIDER, useValue: { getProfile: () => ({ contributors: [TABLE], allowedWidgets: [] }) } },
            ],
        });
    });

    afterEach(() => {
        window.ResizeObserver = originalResizeObserver;
        document.querySelectorAll('.cdk-overlay-container').forEach(c => c.replaceChildren());
    });

    const tiptapOf = (fixture: ComponentFixture<CoolmsEditorComponent>): Editor | undefined =>
        (fixture.componentInstance as unknown as { tiptap: Editor | undefined }).tiptap;

    async function mount(readOnly = false, ofAFile = false): Promise<{ fixture: ComponentFixture<CoolmsEditorComponent>; editor: Editor }> {
        const fixture = TestBed.createComponent(CoolmsEditorComponent);
        fixture.componentRef.setInput('profile', 'document');
        fixture.componentRef.setInput('readOnly', readOnly);
        fixture.componentRef.setInput('preserveDocumentFormatting', ofAFile);
        fixture.componentInstance.content.set(DOC);
        fixture.detectChanges();
        await fixture.whenStable();
        for (let i = 0; i < 50 && tiptapOf(fixture) === undefined; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
        }
        const editor = tiptapOf(fixture);
        expect(editor, 'the subject: a mounted editor').toBeDefined();

        return { fixture, editor: editor! };
    }

    /** Puts the caret inside the first text that reads `text`, and lets the view follow. */
    function caretIn(fixture: ComponentFixture<CoolmsEditorComponent>, editor: Editor, text: string): void {
        let at = -1;
        editor.state.doc.descendants((node, pos) => {
            if (at < 0 && node.isText && node.text === text) at = pos + 1;
        });
        editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at)));
        fixture.detectChanges();
    }

    const row = (fixture: ComponentFixture<CoolmsEditorComponent>): HTMLElement | null =>
        (fixture.nativeElement as HTMLElement).querySelector('.cms-editor__table-row');

    it('keeps all a row of a file says of itself after a word is typed in it, and gives a row inserted below it the same', async () => {
        const { editor } = await mount(false, true);
        const says = (row: string): (string | null)[] => {
            const tr = [...new DOMParser().parseFromString(editor.getHTML(), 'text/html').querySelectorAll('tr')][Number(row)];
            return ['data-height', 'data-row-rule', 'data-cant-split', 'data-repeat-header', 'data-keep'].map((name) => tr.getAttribute(name));
        };
        editor.commands.setContent('<table><tbody><tr data-height="20" data-row-rule="exact" data-cant-split data-repeat-header data-keep="0123456789ab"><td><p>full</p></td></tr>'
            + '<tr><td><p>plain</p></td></tr></tbody></table>');
        const said = ['20', 'exact', '', '', '0123456789ab'];
        expect([says('0'), says('1')]).toEqual([said, [null, null, null, null, null]]);

        editor.state.doc.descendants((node, pos) => { if (node.isText && node.text === 'full') editor.commands.setTextSelection(pos + 1); });
        editor.commands.insertContent('more');
        expect(editor.getHTML()).toContain('more');
        expect(says('0')).toEqual(said);
        expect(editor.commands.addRowAfter()).toBe(true);
        expect(says('1').slice(0, 3), 'the row below is made as the one above, as in Word').toEqual(said.slice(0, 3));
    });

    it('gives a row a height that is heeded: one sized to its content alone takes it, an exact one stays exact', async () => {
        const { editor } = await mount();
        const said = (): unknown[] => editor.state.doc.child(0).children.map((row) => [row.attrs['height'], row.attrs['heightRule'], row.attrs['cantSplit']]);
        editor.commands.setContent('<table><tbody><tr data-height="20" data-row-rule="auto" data-cant-split><td><p>auto</p></td></tr>'
            + '<tr data-height="20" data-row-rule="exact"><td><p>exact</p></td></tr></tbody></table>');
        const give = (text: string, points: number | null): void => {
            editor.state.doc.descendants((node, pos) => { if (node.isText && node.text === text) editor.commands.setTextSelection(pos + 1); });
            expect(setRowHeight(editor, points)).toBe(true);
        };
        give('auto', 30);
        give('exact', 40);
        expect(said()).toEqual([[30, null, true], [40, 'exact', false]]);
        give('exact', null);
        expect(said()[1], 'without a height there is nothing to be exact about').toEqual([null, null, false]);
    });

    it('draws the row under the toolbar, over the page, while the caret is in a table, and only then', async () => {
        const { fixture, editor } = await mount();
        caretIn(fixture, editor, 'Before');
        expect(row(fixture)).toBeNull();

        caretIn(fixture, editor, 'cell');
        const drawn = row(fixture);
        expect(drawn).not.toBeNull();
        const toolbar = (fixture.nativeElement as HTMLElement).querySelector('.cms-editor__toolbar');
        expect(toolbar?.nextElementSibling?.contains(drawn), 'nothing between the two').toBe(true);
        // Over the page alone: a panel beside it does not move.
        expect(drawn!.parentElement?.classList.contains('cms-side-panel__page')).toBe(true);
        expect(drawn!.parentElement?.firstElementChild).toBe(drawn);
        expect(drawn!.querySelector('.tbm')).not.toBeNull();

        caretIn(fixture, editor, 'After');
        expect(row(fixture)).toBeNull();
    });

    it('opens nothing in an overlay', async () => {
        const { fixture, editor } = await mount();
        caretIn(fixture, editor, 'cell');
        expect(document.querySelector('.cdk-overlay-container .tbm')).toBeNull();
    });

    it('acts on the table: adding a row from the row of tools adds it', async () => {
        const { fixture, editor } = await mount();
        caretIn(fixture, editor, 'cell');
        const before = editor.getHTML().split('<tr').length;
        const add = Array.from(row(fixture)!.querySelectorAll('button'))
            .find(b => /row below/i.test(b.getAttribute('title') ?? b.getAttribute('aria-label') ?? ''));
        expect(add, 'a "row below" tool').toBeDefined();
        add!.click();
        expect(editor.getHTML().split('<tr').length).toBe(before + 1);
    });

    it('is one row on a phone too: the rest opens from its end, and acts on the table', async () => {
        const { fixture, editor } = await mount();
        const host = fixture.nativeElement as HTMLElement;
        host.style.cssText = 'position:fixed;left:0;top:0;width:360px;height:640px;display:flex;flex-direction:column';
        document.body.appendChild(host);
        caretIn(fixture, editor, 'cell');
        const settle = async (): Promise<void> => {
            for (let i = 0; i < 4; i++) {
                await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
                fixture.detectChanges();
            }
        };
        await settle();
        expect(row(fixture)!.offsetHeight).toBeLessThan(56);
        row(fixture)!.querySelector<HTMLElement>('[data-test="cms-toolbar-row-more"]')!.click();
        await settle();
        const menu = document.querySelector<HTMLElement>('[data-test="cms-toolbar-row-menu"]')!;
        const toolsIn = (root: ParentNode, which: string): string[] => [...root.querySelectorAll<HTMLElement>(`${which} button`)].map(b => b.title);
        const inRow = toolsIn(row(fixture)!, '.cms-toolbar-row__entry:not([inert])');
        const all = TABLE_MENU_GROUPS.flatMap(g => g.buttons.map(b => b.label));
        expect(inRow.length).toBeGreaterThan(2);
        const inMenu = toolsIn(menu, '.cms-toolbar-row__menu-entry');
        expect([...inRow, ...inMenu].filter(t => all.includes(t)).sort(), 'every tool, and each once').toEqual([...all].sort());
        expect(inMenu, 'the rare ones leave first').toContain('Toggle header row');
        expect(inRow.slice(0, 3)).toEqual(['Insert row above', 'Insert row below', 'Delete row']);
        const rare = menu.querySelector<HTMLElement>('[title="Toggle header row"]')!;
        expect(Math.min(rare.offsetWidth, rare.offsetHeight), 'a finger hits it').toBeGreaterThanOrEqual(40);
        const headers = editor.getHTML().split('<th').length;
        rare.click();
        await settle();
        expect(editor.getHTML().split('<th').length, 'it acts on the table').not.toBe(headers);
        [row(fixture)!, menu].flatMap(root => [...root.querySelectorAll<HTMLElement>(':is(.cms-toolbar-row__entry:not([inert]), .cms-toolbar-row__menu-entry) [title="Delete table"]')])[0].click();
        await settle();
        expect(editor.getHTML()).not.toContain('<table');
        expect(row(fixture)).toBeNull();
        expect(document.querySelector('[data-test="cms-toolbar-row-menu"]'), 'the menu goes with the row').toBeNull();
        host.remove();
    });

    it('no two of them look alike, and the button that puts a table in is not marked as one that is on', async () => {
        const looks = TABLE_MENU_GROUPS.flatMap(({ buttons }) => buttons.map(({ icon, words }) => `${icon} ${words ?? ''}`));
        expect(new Set(looks).size).toBe(looks.length);
        const { fixture, editor } = await mount();
        caretIn(fixture, editor, 'cell');
        const words = (title: string): string => row(fixture)!.querySelector<HTMLElement>(`[title="${title}"]`)!.textContent!.trim();
        expect([words('Delete row'), words('Delete column'), words('Merge cells')]).toEqual(['Delete row', 'Delete column', '']);
        const putsIn = fixture.nativeElement.querySelector('.cms-editor__btn:has(.table), .cms-editor__btn[aria-label="editor.block.table"]') as HTMLElement;
        expect(editor.isActive('table'), 'the subject: the caret is in a table').toBe(true);
        expect(putsIn.classList.contains('cms-editor__btn--active')).toBe(false);
        expect(putsIn.hasAttribute('aria-pressed'), 'a screen reader calls it no switch').toBe(false);
    });

    it('shows no table tools in a read-only editor', async () => {
        const { fixture, editor } = await mount(true);
        caretIn(fixture, editor, 'cell');
        expect(row(fixture)).toBeNull();
    });
});

/** The hand on a table, as in Word: whole rows, columns and the table, the lines between them, and the table moved among the text. */
describe('a table in the hand', () => {
    const TABLE: EditorToolbarNodeManifest = {
        id: 'block:table', group: 'block', priority: 60, icon: 'table', label: 'Table', actionType: 'tiptap.insertTable', actionParams: {},
        extensions: ['table', 'tableRow', 'tableHeader', 'tableCell', 'tableControls'], stateKeys: [],
    };
    const row = (n: number, marks = '', widths = [120, 160, 100]): string => `<tr${marks}>` + ['a', 'b', 'c'].map((c, i) => `<td${widths[i] ? ` colwidth="${widths[i]}"` : ''}><p>${c}${n}</p></td>`).join('') + '</tr>';
    const table = (rows: string, marks = ''): string => `<table${marks}><tbody>${rows}</tbody></table>`;
    const FOUR = '<p>One</p><p>Two</p>' + table(row(1) + row(2) + row(3) + row(4)) + '<p>Three</p>';

    let frame: HTMLElement;
    let fixture: ComponentFixture<CoolmsEditorComponent>;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(), provideHttpClientTesting(), provideCoolmsEditor(),
                { provide: EDITOR_MANIFEST_PROVIDER, useValue: { getProfile: () => ({ contributors: [TABLE], allowedWidgets: [] }) } },
            ],
        });
        frame = document.createElement('div');
        frame.style.cssText = 'position:fixed;left:0;top:0;display:flex;flex-direction:column;width:900px;height:640px';
        document.body.appendChild(frame);
    });
    afterEach(() => { fixture.destroy(); frame.remove(); });

    const settle = async (): Promise<void> => {
        for (let i = 0; i < 3; i++) { await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))); fixture.detectChanges(); }
    };
    const editor = (): Editor => (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;
    const root = (): HTMLElement => editor().view.dom;
    async function mount(html: string, { drawn = 1, document = true, readOnly = false, paper = false } = {}): Promise<void> {
        fixture = TestBed.createComponent(CoolmsEditorComponent);
        frame.appendChild(fixture.nativeElement as HTMLElement);
        // The styles name the element `coolms-editor`; the host of a test is a div, and without them nothing scrolls and what is drawn larger is cut off.
        (fixture.nativeElement as HTMLElement).style.cssText = 'display: flex; flex-direction: column; flex: 1; min-height: 0';
        fixture.componentRef.setInput('profile', 'document');
        fixture.componentRef.setInput('preserveDocumentFormatting', document);
        if (paper) fixture.componentRef.setInput('pageGeometry', { width: '210mm', height: '297mm' });
        fixture.componentRef.setInput('readOnly', readOnly);
        fixture.componentInstance.content.set(html);
        fixture.detectChanges();
        await settle();
        // Drawn larger or smaller, as a page is by its zoom; from the left, where there is room for the handle.
        root().style.cssText += `; margin: 40px 0 0 60px; width: 420px; transform-origin: 0 0; transform: scale(${drawn})`;
    }
    const cell = (text: string): DOMRect => [...root().querySelectorAll<HTMLElement>('td')].find((td) => td.textContent === text)!.getBoundingClientRect();
    const chosen = (): string => [...root().querySelectorAll('.selectedCell')].map((c) => c.textContent).join(' ');
    const says = (): string | undefined => root().parentElement!.dataset['tablePointer'];
    const handle = (): HTMLButtonElement => frame.querySelector<HTMLButtonElement>('.cms-table-hands__handle')!;
    const guide = (): HTMLElement => frame.querySelector<HTMLElement>('.cms-table-hands__guide')!;
    const tool = (label: string): HTMLButtonElement => frame.querySelector<HTMLButtonElement>(`.tbm button[title="${label}"]`)!;
    const blocks = (): string => editor().state.doc.children.map((node) => node.type.name === 'table' ? `table(${node.textContent})` : node.textContent).filter((said) => said !== '').join(' ');

    /** The mouse, as a browser tells of it: where it is, pressed or not, each time both as a pointer and as a mouse. */
    const fire = (kind: 'move' | 'down' | 'up', x: number, y: number, keys: MouseEventInit = {}): boolean => {
        const at = document.elementFromPoint(x, y) ?? document.body;
        const init = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: kind === 'down' ? 1 : 0, ...keys };
        at.dispatchEvent(new PointerEvent(`pointer${kind}`, init));
        return at.dispatchEvent(new MouseEvent(`mouse${kind}`, init));
    };
    const drag = (from: [number, number], to: [number, number]): void => {
        fire('move', ...from);
        fire('down', ...from);
        fire('move', (from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { buttons: 1 });
        fire('move', ...to, { buttons: 1 });
    };
    const letGo = (): void => { fire('up', 5, 5); fixture.detectChanges(); };
    const middle = (box: DOMRect): number => box.top + box.height / 2;
    /** What scrolls around the text. */
    const pane = (): HTMLElement => {
        let at = root().parentElement!;
        while (at !== frame && !(/auto|scroll/.test(getComputedStyle(at).overflowY) && at.scrollHeight > at.clientHeight)) at = at.parentElement!;
        return at;
    };

    it('selects a row from its left, several with a drag, and more with Shift', async () => {
        await mount(FOUR);
        let second = cell('a2');
        fire('move', second.left - 8, middle(second));
        expect(says()).toBe('row');
        expect(getComputedStyle(root()).cursor).toContain('e-resize');
        fire('down', second.left - 8, middle(second));
        letGo();
        expect(chosen()).toBe('a2 b2 c2');
        // The row of table tools has come, and in an editor without pages the text stands lower by it.
        await settle();
        const fourth = cell('a4');
        second = cell('a2');
        fire('down', fourth.left - 8, middle(fourth), { shiftKey: true });
        letGo();
        expect(chosen()).toBe('a2 b2 c2 a3 b3 c3 a4 b4 c4');
        drag([second.left - 8, middle(second)], [second.left + 200, middle(cell('a1'))]);
        letGo();
        expect(chosen()).toBe('a1 b1 c1 a2 b2 c2');
        fire('move', second.left + 50, middle(second));
        expect(says(), 'over the text it is the text again').toBeUndefined();
        const above = [...root().children].find((p) => p.textContent === 'Two')!.getBoundingClientRect();
        fire('move', above.left + 10, above.bottom - 6);
        expect(says(), 'and the line of text above the table is text to its lower edge').toBeUndefined();
    });

    it('draws the letters of every selected cell alike, whatever a site gives selected text', async () => {
        const site = document.head.appendChild(document.createElement('style'));
        site.textContent = '::selection { color: rgb(140, 90, 0); background: rgb(250, 230, 200); }';
        await mount(FOUR);
        const second = cell('a2');
        fire('down', second.left - 8, middle(second));
        letGo();
        await settle();
        const letters = [...root().querySelectorAll<HTMLElement>('.selectedCell, .selectedCell *')];
        const plain = root().querySelector('td:not(.selectedCell)')!;
        const drawn = letters.map((e) => { const held = getComputedStyle(e, '::selection'); return `${held.color} on ${held.backgroundColor}`; });
        const other = getComputedStyle(plain, '::selection').color;
        site.remove();
        expect(letters.length).toBeGreaterThan(3);
        expect(other, 'text outside the selected cells keeps the colour of the site').toBe('rgb(140, 90, 0)');
        expect(drawn).toEqual(letters.map((e) => `${getComputedStyle(e).color} on rgba(0, 0, 0, 0)`));
    });

    it('selects a column from above, and the tools act on all of it', async () => {
        await mount(FOUR, { drawn: 0.6 });
        const b = cell('b1');
        fire('move', b.left + b.width / 2, b.top - 2);
        expect(says()).toBe('column');
        drag([b.left + b.width / 2, b.top - 2], [cell('c1').left + 20, b.top - 2]);
        letGo();
        expect(chosen()).toBe('b1 c1 b2 c2 b3 c3 b4 c4');
        tool('Delete column').click();
        expect(blocks()).toBe('One Two table(a1a2a3a4) Three');
    });

    it('selects the whole table at its corner, and the tools remove it', async () => {
        await mount(FOUR);
        expect(handle().hidden).toBe(true);
        const third = cell('b3');
        fire('move', third.left + 30, middle(third));
        expect(handle().hidden).toBe(false);
        const at = handle().getBoundingClientRect(), first = cell('a1');
        expect(at.right <= first.left && at.bottom <= first.top, 'left of it and above').toBe(true);
        fire('down', at.left + 9, at.top + 9);
        letGo();
        expect(chosen().split(' ')).toHaveLength(12);
        tool('Delete row').click();
        expect(blocks()).toBe('One Two Three');
    });

    it('moves the table among the text: a line shows where it will stand, and one step takes it back', async () => {
        await mount(FOUR, { drawn: 1.4 });
        const paragraph = (said: string): DOMRect => [...root().children].find((p) => p.textContent === said)!.getBoundingClientRect();
        const start = (): [number, number] => {
            const b = cell('b1');
            fire('move', b.left + 30, middle(b));
            const at = handle().getBoundingClientRect();
            return [at.left + 9, at.top + 9];
        };
        drag(start(), [paragraph('Two').left + 20, paragraph('Two').top + 3]);
        expect(Math.abs(guide().getBoundingClientRect().top - paragraph('Two').top)).toBeLessThan(2);
        expect(blocks(), 'nothing moves before it is let go').toMatch(/^One Two table/);
        letGo();
        expect(blocks()).toBe('One table(a1b1c1a2b2c2a3b3c3a4b4c4) Two Three');
        expect(root().querySelectorAll('table')).toHaveLength(1);
        expect(chosen().split(' '), 'and it is selected there').toHaveLength(12);
        editor().commands.undo();
        expect(blocks()).toMatch(/^One Two table.* Three$/);
        drag(start(), [paragraph('Three').left + 20, paragraph('Three').bottom + 30]);
        letGo();
        expect(blocks()).toMatch(/^One Two Three table/);
        drag(start(), [paragraph('One').left + 20, paragraph('One').top]);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        letGo();
        expect(blocks(), 'Escape leaves it').toMatch(/^One Two Three table/);
        expect(guide().hidden).toBe(true);
    });

    /** Every block of the text, an empty paragraph as a dash. */
    const all = (): string => editor().state.doc.children.map((node) => node.type.name === 'table' ? `table(${node.textContent})` : node.textContent || '-').join(' ');
    const said = (text: string): DOMRect => [...root().children].find((p) => p.textContent === text)!.getBoundingClientRect();
    /** The table with this cell taken at its corner and let go at this height. */
    const carry = (text: string, y: number): void => {
        const box = cell(text);
        fire('move', box.left + 30, middle(box));
        const at = handle().getBoundingClientRect();
        drag([at.left + 9, at.top + 9], [box.left + 30, y]);
        letGo();
    };

    it('sets a moved table apart from another one, from the end of the text, and the two it stood between', async () => {
        await mount(`<p>One</p>${table(row(1))}<p>Two</p>${table(row(2))}<p>End</p>`);
        carry('b1', said('Two').bottom - 2);
        expect(all(), 'two tables with nothing between are one in a Word file').toBe('One Two table(a1b1c1) - table(a2b2c2) End');
        expect(chosen(), 'the moved one is selected').toBe('a1 b1 c1');
        editor().commands.undo();
        expect(all(), 'one step').toBe('One table(a1b1c1) Two table(a2b2c2) End');
        carry('b1', said('End').top + 2);
        expect([all(), chosen()]).toEqual(['One Two table(a2b2c2) - table(a1b1c1) End', 'a1 b1 c1']);
        carry('b1', said('End').bottom + 20);
        expect(all(), 'a text does not end with a table').toBe('One Two table(a2b2c2) - End table(a1b1c1) -');

        fixture.destroy();
        await mount(`<p>One</p>${table(row(1))}${table(row(2))}${table(row(3))}<p>End</p>`);
        carry('b2', said('One').top + 2);
        expect(all()).toBe('table(a2b2c2) One table(a1b1c1) - table(a3b3c3) End');
        editor().commands.undo();
        carry('b2', said('End').bottom + 20);
        expect([all(), chosen()], 'down, past the paragraph that came where it stood').toEqual(['One table(a1b1c1) - table(a3b3c3) End table(a2b2c2) -', 'a2 b2 c2']);
    });

    it('keeps a floating table with its paragraph: what is let go above the paragraph stands above both', async () => {
        const floats = ' data-float="h:margin xspec:right v:text y:0"';
        await mount(`${table(row(1))}<p>One</p>${table(row(2), floats)}<p>Two</p><p>End</p>`);
        carry('b1', said('Two').top + 2);
        expect(all()).toBe('One table(a1b1c1) table(a2b2c2) Two End');
        carry('b1', said('Two').top + 2);
        expect(all(), 'where it stands already').toBe('One table(a1b1c1) table(a2b2c2) Two End');
        carry('b1', said('Two').bottom - 2);
        expect(all()).toBe('One table(a2b2c2) Two table(a1b1c1) End');
        const floating = cell('b2');
        fire('move', floating.left + 30, middle(floating));
        const shown = (): string[] => [handle().title, handle().querySelector('i')!.className, getComputedStyle(handle()).cursor];
        expect(shown(), 'its own place is that of its file, and nothing suggests a move').toEqual(['Select the table', 'bi bi-table', 'pointer']);
        const inText = cell('b1');
        fire('move', inText.left + 30, middle(inText));
        expect(shown(), 'one in the text says both things').toEqual(['Click to select, drag to move', 'bi bi-arrows-move', 'move']);
    });

    it('deletes the table where every row, or every column, is touched by what is selected', async () => {
        const select = (what: 'row' | 'column', from: number, to: number): void => {
            const { state, view } = editor(), pos = state.doc.children.findIndex((node) => node.type.name === 'table') === 1 ? state.doc.child(0).nodeSize : 0;
            view.dispatch(state.tr.setSelection(cellsOf(state.doc, pos, what, from, to)));
        };
        const two = `<p>One</p>${table(row(1) + row(2))}<p>End</p>`;
        for (const [html, what, at, command, left] of [
            [two, 'column', 1, 'deleteRow', 'One End'], [two, 'row', 0, 'deleteColumn', 'One End'],
            [two, 'column', 1, 'deleteColumn', 'One table(a1c1a2c2) End'], [two, 'row', 0, 'deleteRow', 'One table(a2b2c2) End'],
        ] as const) {
            await mount(html);
            select(what, at, at);
            expect(runTableCommand(editor(), command)).toBe(true);
            expect(all(), `${command} with a ${what} selected`).toBe(left);
            fixture.destroy();
        }
        await mount(`<p>One</p>${table(row(1))}<p>End</p>`);
        editor().commands.setTextSelection(9);
        expect(runTableCommand(editor(), 'deleteRow')).toBe(true);
        expect(all(), 'the caret in the only row').toBe('One End');

        fixture.destroy();
        await mount(`<p>One</p>${table('<tr><td rowspan="2"><p>label</p></td><td><p>b1</p></td></tr><tr><td><p>b2</p></td></tr>')}<p>End</p>`);
        editor().commands.setTextSelection(10);
        runTableCommand(editor(), 'deleteRow');
        expect(all(), 'the caret in a label beside every row').toBe('One table(labelb1b2) End');
    });

    it('lets go where the release was never told: a hand without a button drags nothing', async () => {
        await mount(FOUR);
        const second = cell('a2');
        drag([second.left - 8, middle(second)], [second.left - 8, middle(cell('a3'))]);
        fire('move', second.left - 8, middle(cell('a4')));
        fire('move', second.left - 8, middle(cell('a4')), { buttons: 1 });
        expect(chosen()).toBe('a2 b2 c2 a3 b3 c3');
    });

    const widths = (): unknown => editor().state.doc.children.find((node) => node.type.name === 'table')!.child(1).children.map((c) => (c.attrs['colwidth'] as number[] | null)?.[0] ?? null);

    it('moves the line between two columns by the way of the hand on the page, whatever the zoom', async () => {
        await mount('<p>One</p>' + table(row(1) + row(2), ' data-width-twips="5700"'), { drawn: 1.6 });
        const a = cell('a2');
        fire('move', a.right - 2, middle(a));
        expect(says()).toBe('column-line');
        expect(getComputedStyle(root()).cursor).toBe('col-resize');
        drag([a.right - 2, middle(a)], [a.right + 46, middle(a)]);
        expect(Math.abs(guide().getBoundingClientRect().left - a.right - 48)).toBeLessThan(2);
        expect(widths(), 'a line alone, until it is let go').toEqual([120, 160, 100]);
        letGo();
        expect(widths(), 'what one gains the next one gives').toEqual([150, 130, 100]);
        drag([cell('a2').right - 2, middle(a)], [cell('a2').right + 900, middle(a)]);
        letGo();
        expect(widths(), 'and never all of it').toEqual([260, 20, 100]);
        const c = cell('c2');
        drag([c.right + 2, middle(c)], [c.right + 34, middle(c)]);
        letGo();
        expect(widths(), 'the edge makes the table wider').toEqual([260, 20, 120]);
        expect(editor().getHTML()).toContain('data-width-twips="6000"');
    });

    it('counts the way of a line on the page, so a pane that scrolls meanwhile changes nothing', async () => {
        await mount(Array.from({ length: 30 }, (_, i) => `<p>Line ${i}</p>`).join('') + table(row(1) + row(2)) + Array.from({ length: 30 }, (_, i) => `<p>Below ${i}</p>`).join(''));
        const scrolls = pane();
        scrolls.scrollTop += cell('b1').top - 300;
        expect(scrolls.scrollTop, 'the pane scrolls').toBeGreaterThan(0);
        const b = cell('b1'), x = b.left + b.width / 2;
        drag([x, b.bottom - 1], [x, b.bottom + 9]);
        scrolls.scrollTop += 25;
        fire('move', x, b.bottom + 9, { buttons: 1 });
        expect(Math.abs(guide().getBoundingClientRect().top - b.bottom - 10), 'the line stays under the hand').toBeLessThan(2);
        letGo();
        expect(Math.abs(cell('b1').height - b.height - 35)).toBeLessThan(2.5);
    });

    it('states every column at the first drag in a document, a merged cell included, and only the two beside the line in a page', async () => {
        const bare = '<tr><td colspan="2"><p>both</p></td><td><p>c1</p></td></tr>' + row(2, '', []);
        const cells = (): unknown => editor().state.doc.child(0).children.map((r) => r.children.map((c) => c.attrs['colwidth'] as unknown));
        for (const document of [true, false]) {
            await mount(table(bare) + '<p>End</p>', { document });
            const a = cell('a2'), third = Math.round(cell('c2').width);
            const [left, right] = [Math.round(a.width) + 30, Math.round(cell('b2').width) - 30];
            drag([a.right - 1, middle(a)], [a.right + 29, middle(a)]);
            letGo();
            expect(cells()).toEqual([[[left, right], document ? [third] : null], [[left], [right], document ? [third] : null]]);
            if (document) { fixture.destroy(); }
        }
    });

    it('moves the line under a row: a height in points, exact where it was exact, and heeded where the content decided', async () => {
        await mount('<p>One</p>' + table(row(1, ' data-height="30" data-row-rule="exact"') + row(2, ' data-height="30" data-row-rule="auto"') + row(3)), { drawn: 2 });
        const rows = (): unknown => editor().state.doc.child(1).children.map((r) => [r.attrs['height'], r.attrs['heightRule']]);
        for (const [text, n] of [['b1', 0], ['b2', 1]] as const) {
            const b = cell(text), x = b.left + b.width / 2;
            fire('move', x, b.bottom - 2);
            expect(says()).toBe('row-line');
            drag([x, b.bottom - 2], [x, b.bottom + 38]);
            expect(Math.abs(guide().getBoundingClientRect().top - b.bottom - 40)).toBeLessThan(2);
            letGo();
            expect(Math.abs(cell(text).height - b.height - 40), `row ${n + 1} is 20 pixels of the page higher`).toBeLessThan(2.5);
        }
        expect((rows() as [number, string | null][]).map(([, rule]) => rule)).toEqual(['exact', null, null]);
    });

    it('takes the outer border itself as well: half of it belongs to no cell', async () => {
        await mount(FOUR);
        frame.insertAdjacentHTML('beforeend', '<style>.ProseMirror td { border: 8px solid !important }</style>');
        const first = cell('a1'), last = cell('c4');
        for (const [x, y, kind] of [
            [first.left - 2, middle(first), 'row'], [first.left + 30, first.top - 2, 'column'],
            [last.right + 2, middle(last), 'column-line'], [last.left + 30, last.bottom + 2, 'row-line'],
        ] as const) {
            expect(document.elementFromPoint(x, y)?.tagName, 'on the border').toBe('TABLE');
            fire('move', x, y);
            expect(says()).toBe(kind);
        }
    });

    it('leaves the gap between two pages alone, also where it is drawn above the first row of a table', async () => {
        await mount(`<p>One</p>${table(row(1) + row(3))}<p>Two</p>${table(row(2))}<p>End</p>`);
        frame.insertAdjacentHTML('beforeend', '<style>.cms-page-gap { pointer-events: none } .cms-page-gap td { border: 0 !important; height: 120px }</style>');
        const gap = (): HTMLElement => {
            const drawn = document.createElement('tr');
            drawn.className = 'cms-page-gap';
            drawn.innerHTML = '<td colspan="3"></td>';
            return drawn;
        };
        const { doc } = editor().state, first = doc.child(0).nodeSize + 1, second = first + doc.child(1).child(0).nodeSize;
        editor().registerPlugin(new Plugin({
            props: { decorations: (state) => DecorationSet.create(state.doc, state.doc.eq(doc) ? [first, second].map((pos) => Decoration.widget(pos, gap, { side: -1 })) : []) },
        }));
        await settle();
        const a = cell('a1'), lower = cell('a3');
        expect([a.top - said('One').bottom, lower.top - a.bottom].every((room) => room > 100), 'both gaps are drawn').toBe(true);
        for (const [x, y] of [[a.left + 30, a.top - 60], [a.left - 8, a.top - 60], [a.left - 8, a.bottom + 60], [cell('c1').right + 2, a.bottom + 60]] as const) {
            fire('move', x, y);
            expect(says(), `${x - a.left}, ${y - a.top}`).toBeUndefined();
        }
        fire('move', a.left + 30, a.top - 60);
        expect(handle().hidden).toBe(true);
        fire('move', a.left + 30, a.top - 5);
        expect(says(), 'right above its first row').toBe('column');
        expect(Math.abs(handle().getBoundingClientRect().bottom - a.top), 'the handle stands at its first row').toBeLessThan(6);
        drag([a.right - 2, middle(a)], [a.right + 20, middle(a)]);
        expect(Math.abs(guide().getBoundingClientRect().top - a.top), 'so does the line of a column').toBeLessThan(2);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        carry('b2', a.top - 3);
        expect(all(), 'what is let go above its first row stands above it').toBe('One table(a2b2c2) - table(a1b1c1a3b3c3) Two End');
    });

    it('puts a table above a paragraph that opens a page where the line shows it: at the text and not at the foot of the page before', async () => {
        await mount(`<p>One</p><p>Two</p>${table(row(1))}<p>End</p>`);
        const { doc } = editor().state, start = doc.child(0).nodeSize + 1;
        const gap = (): HTMLElement => {
            const drawn = document.createElement('div');
            drawn.className = 'cms-page-gap';
            drawn.style.cssText = 'display: block; height: 120px; pointer-events: none';
            return drawn;
        };
        editor().registerPlugin(new Plugin({
            props: { decorations: (state) => state.doc.eq(doc) ? DecorationSet.create(state.doc, [Decoration.widget(start, gap, { side: -1 })]) : null },
        }));
        await settle();
        const text = root().querySelector('.cms-page-gap')!.getBoundingClientRect().bottom, box = cell('b1');
        expect(text - said('One').bottom, 'the gap is drawn').toBeGreaterThan(100);
        fire('move', box.left + 30, middle(box));
        const at = handle().getBoundingClientRect();
        drag([at.left + 9, at.top + 9], [box.left + 30, text + 3]);
        expect(Math.abs(guide().getBoundingClientRect().top - text), 'the line is at the text').toBeLessThan(2);
        letGo();
        expect(all()).toBe('One table(a1b1c1) Two End');
    });

    it('gives every selected row a height, and says one only where they agree', async () => {
        await mount(FOUR);
        const field = (): HTMLInputElement => frame.querySelector<HTMLInputElement>('.tbm__number')!;
        const second = cell('a2');
        drag([second.left - 8, middle(second)], [second.left - 8, middle(cell('a3'))]);
        letGo();
        await settle();
        field().value = '40';
        field().dispatchEvent(new Event('change'));
        const heights = (): unknown => editor().state.doc.child(2).children.map((r) => r.attrs['height'] as unknown);
        expect(heights()).toEqual([null, 40, 40, null]);
        await settle();
        expect(field().value).toBe('40');
        editor().view.dispatch(editor().state.tr.setSelection(allCellsOf(editor().state.doc, 10)));
        await settle();
        expect(field().value).toBe('');
    });

    it('says the height and the repeat of the row the caret is in, also when it goes from one row to another', async () => {
        await mount('<p>One</p>' + table(row(1, ' data-height="30" data-repeat-header="1"') + row(2, ' data-height="18"') + row(3)));
        const says = (): unknown => [frame.querySelector<HTMLInputElement>('.tbm__number')!.value, frame.querySelector<HTMLInputElement>('.tbm [type="checkbox"]')!.checked];
        const at = (text: string): Promise<void> => {
            const { state, view } = editor();
            state.doc.descendants((node, pos) => { if (node.isText && node.text === text) view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, pos))); });
            return settle();
        };
        const said: unknown[] = [];
        for (const text of ['a1', 'b2', 'c3', 'a1']) { await at(text); said.push(says()); }
        expect(said).toEqual([['30', true], ['18', false], ['', false], ['30', true]]);
    });

    it('keeps the page under the hand: the row of tools comes when the button is let go', async () => {
        await mount(FOUR);
        const tools = (): Element | null => frame.querySelector('.cms-editor__table-row');
        editor().view.dispatch(editor().state.tr.setSelection(TextSelection.create(editor().state.doc, 1)));
        await settle();
        const b = cell('b2');
        document.elementFromPoint(b.left + 20, middle(b))!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        editor().view.dispatch(editor().state.tr.setSelection(allCellsOf(editor().state.doc, 10)));
        await settle();
        expect(tools(), 'held').toBeNull();
        window.dispatchEvent(new PointerEvent('pointerup'));
        await settle();
        expect(tools(), 'let go').not.toBeNull();
    });

    it('opens a file that begins with a table at its beginning, its tools already shown', async () => {
        await mount(table(Array.from({ length: 60 }, (_, i) => row(i + 1)).join('')) + '<p>End</p>');
        expect(frame.querySelector('.cms-editor__table-row')).not.toBeNull();
        expect([pane() !== frame, pane().scrollTop], 'it could be scrolled, and is not').toEqual([true, 0]);
    });

    it('leaves a tap of a finger near a line to the text, and puts the handle away when the page changes its size under it', async () => {
        await mount(FOUR);
        const second = cell('a2'), x = second.left + 2;
        document.elementFromPoint(x, middle(second))!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
        const tap = new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: x, clientY: middle(second) });
        document.elementFromPoint(x, middle(second))!.dispatchEvent(tap);
        window.dispatchEvent(new PointerEvent('pointerup'));
        expect(chosen()).toBe('');

        fire('move', second.left + 30, middle(second));
        expect(handle().hidden).toBe(false);
        root().parentElement!.style.flex = '0 0 300px';
        await settle();
        expect(handle().hidden, 'a mouse finds it again with its next move').toBe(true);
    });

    it('in a document: the Table tab comes beside the tab in use and the page stays; chosen, it goes with the table and the tab before is back', async () => {
        await mount(FOUR, { paper: true });
        const tabs = (): string[] => [...frame.querySelectorAll<HTMLElement>('[role="tab"]')].map((tab) => tab.textContent!.trim() + (tab.getAttribute('aria-selected') === 'true' ? '*' : ''));
        const into = async (text: string): Promise<void> => {
            let at = -1;
            editor().state.doc.descendants((node, pos) => { if (at < 0 && node.isText && node.text === text) at = pos + 1; });
            editor().chain().focus(at, { scrollIntoView: false }).run();
            await settle();
        };
        await into('One');
        expect(tabs()).toEqual(['Home*', 'Insert']);
        const before = cell('a1').top;
        await into('a1');
        expect(tabs()).toEqual(['Home*', 'Insert', 'Table']);
        expect(cell('a1').top, 'nothing moved under the mouse').toBe(before);
        expect(frame.querySelector('.tbm'), 'its tools wait for a press').toBeNull();

        frame.querySelector<HTMLElement>('[data-tab="table"]')!.click();
        await settle();
        expect(tabs()).toEqual(['Home', 'Insert', 'Table*']);
        // One frame more: what is measured has to be what was painted, not what the last check of the editor has just written.
        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
        expect(Math.abs(cell('a1').top - before), 'chosen, its tools take no other height and the page stays').toBeLessThanOrEqual(1);
        tool('Insert row below').click();
        await settle();
        expect(editor().getHTML().match(/<tr/g)).toHaveLength(5);

        await into('One');
        expect(tabs()).toEqual(['Home*', 'Insert']);
        await into('a2');
        expect(tabs(), 'where it was chosen, it is shown again').toEqual(['Home', 'Insert', 'Table*']);
    });

    it('leaves a table that is only read alone', async () => {
        await mount(FOUR, { readOnly: true });
        const second = cell('a2');
        fire('move', second.left - 8, middle(second));
        fire('down', second.left - 8, middle(second));
        letGo();
        expect([says(), handle().hidden, chosen()]).toEqual([undefined, true, '']);
    });

    it('lets the handle at the margin drag the other blocks, and leaves a table to its own', async () => {
        await mount(FOUR);
        const grip = frame.querySelector<HTMLElement>('.cms-drag-handle')!;
        const two = [...root().children].find((p) => p.textContent === 'Two')!.getBoundingClientRect();
        fire('move', two.left + 5, middle(two));
        expect(grip.style.display).toBe('flex');
        const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        grip.dispatchEvent(press);
        expect(press.defaultPrevented, 'an answered press is no drag').toBe(false);
        const third = cell('b3');
        fire('move', third.left + 30, middle(third));
        expect(grip.style.display).toBe('none');
    });
});
