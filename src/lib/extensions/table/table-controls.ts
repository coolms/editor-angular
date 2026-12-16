import { Extension } from '@tiptap/core';

/**
 * `tableControls` extension: declared by the `block:table` contributor so it loads exactly when tables are enabled for
 * a profile. It carries no schema and no plugin; its presence is what tells the editor to draw the table tools as a row
 * under its toolbar while the caret is in a table.
 */
export function createTableControls(): Extension {
    return Extension.create({ name: 'tableControls' });
}
