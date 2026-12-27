import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { CoolmsEditorComponent } from '../../editor.component';
import { EDITOR_MANIFEST_PROVIDER, type EditorToolbarNodeManifest } from '../../editor.types';
import { provideCoolmsEditor } from '../../providers/provide-coolms-editor';
import { TABLE_MENU_GROUPS, setRowHeight } from './table-commands';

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

    it('draws the row right under the toolbar while the caret is in a table, and only then', async () => {
        const { fixture, editor } = await mount();
        caretIn(fixture, editor, 'Before');
        expect(row(fixture)).toBeNull();

        caretIn(fixture, editor, 'cell');
        const drawn = row(fixture);
        expect(drawn).not.toBeNull();
        expect(drawn!.previousElementSibling?.classList.contains('cms-editor__toolbar')).toBe(true);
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
        expect([...inRow, ...toolsIn(menu, '.cms-toolbar-row__menu-entry')].filter(t => all.includes(t))).toEqual(all);
        const last = menu.querySelector<HTMLElement>('[title="Delete table"]')!;
        expect(Math.min(last.offsetWidth, last.offsetHeight), 'a finger hits it').toBeGreaterThanOrEqual(40);
        last.click();
        await settle();
        expect(editor.getHTML()).not.toContain('<table');
        expect(row(fixture)).toBeNull();
        expect(document.querySelector('[data-test="cms-toolbar-row-menu"]'), 'the menu goes with the row').toBeNull();
        host.remove();
    });

    it('shows no table tools in a read-only editor', async () => {
        const { fixture, editor } = await mount(true);
        caretIn(fixture, editor, 'cell');
        expect(row(fixture)).toBeNull();
    });
});
