import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { CoolmsEditorComponent } from '../../editor.component';
import { EDITOR_MANIFEST_PROVIDER, type EditorToolbarNodeManifest } from '../../editor.types';
import { provideCoolmsEditor } from '../../providers/provide-coolms-editor';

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

    async function mount(readOnly = false): Promise<{ fixture: ComponentFixture<CoolmsEditorComponent>; editor: Editor }> {
        const fixture = TestBed.createComponent(CoolmsEditorComponent);
        fixture.componentRef.setInput('profile', 'document');
        fixture.componentRef.setInput('readOnly', readOnly);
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

    it('shows no table tools in a read-only editor', async () => {
        const { fixture, editor } = await mount(true);
        caretIn(fixture, editor, 'cell');
        expect(row(fixture)).toBeNull();
    });
});
