import type { Editor } from '@tiptap/core';
import type { Node as PmNode } from '@tiptap/pm/model';
import { CellSelection, isInTable, selectedRect } from '@tiptap/pm/tables';
import type { CellAlign } from './table-cell';
import { selectedRows, withHeight } from './table-places';

/**
 * Generic in-table command vocabulary. The bubble-menu buttons and the
 * `tiptap.tableCommand` action handler both route through {@link runTableCommand}
 * so the command -> Tiptap-chain mapping lives in exactly one place.
 */
export type TableCommand =
    | 'addRowBefore' | 'addRowAfter'
    | 'addColumnBefore' | 'addColumnAfter'
    | 'deleteRow' | 'deleteColumn' | 'deleteTable'
    | 'toggleHeaderRow' | 'mergeCells' | 'splitCell'
    | 'alignLeft' | 'alignCenter' | 'alignRight';

/**
 * Minimal typed view of the Tiptap chain after the table extensions augment
 * it. The stock `@tiptap/extension-table` commands aren't reliably visible on
 * `editor.chain()`'s base type (mirrors TableInsertHandler's local cast for
 * `insertTable`), so we name just the subset we call.
 */
interface TableChain {
    focus(): TableChain;
    run(): boolean;
    addRowBefore(): TableChain;
    addRowAfter(): TableChain;
    addColumnBefore(): TableChain;
    addColumnAfter(): TableChain;
    deleteRow(): TableChain;
    deleteColumn(): TableChain;
    deleteTable(): TableChain;
    toggleHeaderRow(): TableChain;
    mergeCells(): TableChain;
    splitCell(): TableChain;
    setCellAttribute(name: string, value: unknown): TableChain;
}

const ALIGN_BY_COMMAND: Partial<Record<TableCommand, CellAlign>> = {
    alignLeft:   'start',
    alignCenter: 'center',
    alignRight:  'end',
};

/**
 * Whether what is selected touches every row of its table, or every column: one column selected touches every row. A caret alone
 * does where there is a single one; in a cell merged over all of them, the label at the side of a table, it stands for that cell.
 */
function touchesEvery(editor: Editor, what: 'row' | 'column'): boolean {
    if (!isInTable(editor.state)) return false;
    const { top, bottom, left, right, map } = selectedRect(editor.state);
    if (!(editor.state.selection instanceof CellSelection)) return (what === 'row' ? map.height : map.width) === 1;

    return what === 'row' ? top === 0 && bottom === map.height : left === 0 && right === map.width;
}

/**
 * Run a table command by name against the editor's current selection. Returns
 * the Tiptap command's own boolean (`false` = not applicable here, e.g. merge
 * with no multi-cell selection). Unknown commands warn + no-op.
 *
 * `.focus()` re-asserts the editor selection the bubble menu deliberately kept
 * (its buttons `preventDefault` mousedown), so cell-selection commands like
 * `mergeCells` still see the selected range.
 */
export function runTableCommand(editor: Editor, command: string): boolean {
    const chain = (editor.chain() as unknown as TableChain).focus();

    const align = ALIGN_BY_COMMAND[command as TableCommand];
    if (align) {
        return chain.setCellAttribute('align', align).run();
    }

    switch (command) {
        case 'addRowBefore':    return chain.addRowBefore().run();
        case 'addRowAfter':     return chain.addRowAfter().run();
        case 'addColumnBefore': return chain.addColumnBefore().run();
        case 'addColumnAfter':  return chain.addColumnAfter().run();
        // Every row of a table, or every column, is the table, as in Word: the stock commands do nothing then.
        case 'deleteRow':       return (touchesEvery(editor, 'row') ? chain.deleteTable() : chain.deleteRow()).run();
        case 'deleteColumn':    return (touchesEvery(editor, 'column') ? chain.deleteTable() : chain.deleteColumn()).run();
        case 'deleteTable':     return chain.deleteTable().run();
        case 'toggleHeaderRow': return chain.toggleHeaderRow().run();
        case 'mergeCells':      return chain.mergeCells().run();
        case 'splitCell':       return chain.splitCell().run();
        default:
            console.warn(`[coolms-editor] Unknown table command "${command}"`);
            return false;
    }
}

/** The height stated on the selected rows, in points; null where none states one or they differ. Without a selection of cells: the caret's row. */
export function currentRowHeight(editor: Editor): number | null {
    const heights = selectedRows(editor.state).map(({ node }) => node.attrs['height'] as number | null);
    const [first] = heights;

    return typeof first === 'number' && first > 0 && heights.every((height) => height === first) ? first : null;
}

/** Whether every selected row, or the caret's, repeats at the top of every page. */
export function currentRowRepeatsHeader(editor: Editor): boolean {
    const rows = selectedRows(editor.state);

    return rows.length > 0 && rows.every(({ node }) => node.attrs['repeatHeader'] === true);
}

/** Gives every selected row, or the caret's, these attributes: a height and a repeat are facts of a row, not of its cells. */
function setRows(editor: Editor, attrs: (row: PmNode) => Record<string, unknown>): boolean {
    const { state, view } = editor;
    const rows = selectedRows(state);
    if (rows.length === 0) return false;
    const tr = state.tr;
    for (const { pos, node } of rows) tr.setNodeMarkup(pos, undefined, attrs(node));
    view.dispatch(tr);

    return true;
}

/** Makes the selected rows repeat at the top of every page, or no longer. */
export const setRowRepeatHeader = (editor: Editor, repeat: boolean): boolean => setRows(editor, (row) => ({ ...row.attrs, repeatHeader: repeat }));

/** Sets the height of the selected rows in points; null clears it, and the rows are as tall as their tallest cell again. */
export const setRowHeight = (editor: Editor, points: number | null): boolean => setRows(editor, (row) => withHeight(row, points));

/** One bubble-menu button. `icon` is a bootstrap-icons class suffix. */
export interface TableMenuButton {
    readonly command: TableCommand;
    readonly icon:    string;
    readonly label:   string;
    /** Said beside the icon, where the icon alone would have to be guessed. */
    readonly words?:  string;
}

/** Buttons rendered as one separated group in the bubble menu. */
export interface TableMenuGroup {
    readonly key:     string;
    readonly buttons: ReadonlyArray<TableMenuButton>;
}

/**
 * The bubble-menu layout: rows - columns - cells - alignment - table, each a
 * separated group. Labels double as tooltip + aria-label (the toolbar's i18n
 * layer isn't wired for these yet -- English fallback, matching the editor's
 * BUILTIN_LABEL_FALLBACKS convention).
 */
export const TABLE_MENU_GROUPS: ReadonlyArray<TableMenuGroup> = [
    {
        key: 'rows',
        buttons: [
            { command: 'addRowBefore', icon: 'bi-arrow-bar-up',   label: 'Insert row above' },
            { command: 'addRowAfter',  icon: 'bi-arrow-bar-down', label: 'Insert row below' },
            { command: 'deleteRow',    icon: 'bi-x-square',       label: 'Delete row', words: 'Delete row' },
        ],
    },
    {
        key: 'cols',
        buttons: [
            { command: 'addColumnBefore', icon: 'bi-arrow-bar-left',  label: 'Insert column left' },
            { command: 'addColumnAfter',  icon: 'bi-arrow-bar-right', label: 'Insert column right' },
            { command: 'deleteColumn',    icon: 'bi-x-square',        label: 'Delete column', words: 'Delete column' },
        ],
    },
    {
        key: 'cells',
        buttons: [
            { command: 'mergeCells',      icon: 'bi-union',        label: 'Merge cells' },
            { command: 'splitCell',       icon: 'bi-layout-split', label: 'Split cell' },
            { command: 'toggleHeaderRow', icon: 'bi-border-top',   label: 'Toggle header row', words: 'Header row' },
        ],
    },
    {
        key: 'align',
        buttons: [
            { command: 'alignLeft',   icon: 'bi-text-left',   label: 'Align column left' },
            { command: 'alignCenter', icon: 'bi-text-center', label: 'Align column center' },
            { command: 'alignRight',  icon: 'bi-text-right',  label: 'Align column right' },
        ],
    },
    {
        key: 'table',
        buttons: [
            { command: 'deleteTable', icon: 'bi-trash', label: 'Delete table' },
        ],
    },
];
