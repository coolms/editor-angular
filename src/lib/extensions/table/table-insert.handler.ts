import { Overlay } from '@angular/cdk/overlay';
import type { Editor } from '@tiptap/core';
import type { EditorActionContext, EditorActionHandler } from '../../editor.types';
import { openGridPicker } from '../grid-layout/grid-picker';
import { asInAFile, roomAt, tablesAround } from './new-table';

/** Tiptap's table extension augments Editor's command map with insertTable. */
type EditorWithTable = Editor & {
    commands: Editor['commands'] & {
        insertTable: (options: { rows: number; cols: number; withHeaderRow?: boolean }) => boolean;
    };
};

/**
 * Handles `table.insert`. Reuses the same visual picker as `gridLayout.insert`
 * -- only the noun differs in the live label -- and dispatches Tiptap's
 * `insertTable` command. On a page a new table has a `<th>` header row.
 *
 * In a document kept as a file it is the table Word makes: no head row, a line
 * of half a point on every side, the margins of Word's cells, and columns that
 * fill the text of the page or the cell it stands in. All of it is stated on the
 * table, so that it is drawn the way it is saved.
 *
 * Tables are tabular-data primitives, distinct from gridLayout which is a
 * layout primitive. Keep them separate at authoring time so future export
 * adapters (DOCX, email later) can decide how to map each one to the
 * target's available constructs.
 */
export class TableInsertHandler implements EditorActionHandler {
    async execute(
        _params: Readonly<Record<string, unknown>>,
        ctx: EditorActionContext,
    ): Promise<void> {
        const overlay = ctx.injector.get(Overlay);
        const dimensions = await openGridPicker(overlay, ctx.injector, {
            noun: 'table',
            anchor: ctx.anchor ?? null,
        });
        if (!dimensions) return;

        const editor = ctx.editor as EditorWithTable;
        const { $from } = editor.state.selection;
        const around = tablesAround($from);
        const room = ctx.textWidthPx ? roomAt($from, ctx.textWidthPx) : null;
        const put = editor.chain().focus().insertTable({
            rows: dimensions.rows,
            cols: dimensions.cols,
            withHeaderRow: ctx.ofAFile !== true,
        });
        if (ctx.ofAFile === true) {
            // Only the new table: where none could be put in, the caret still stands in the one around it.
            put.command(({ tr }) => { if (tablesAround(tr.selection.$from) > around) asInAFile(tr, room); return true; });
        }
        put.run();
    }
}
