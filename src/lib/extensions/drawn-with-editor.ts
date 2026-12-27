import { ChangeDetectorRef, DestroyRef, inject } from '@angular/core';
import type { Editor } from '@tiptap/core';

/**
 * For the tools of what is selected, called as such a component is made: it is drawn again after every step of the editor.
 * Its fields read the selection, and none of its inputs changes when another row or another picture is selected.
 */
export function drawnWithEditor(editor: Editor): void {
    const drawn = inject(ChangeDetectorRef), again = (): void => drawn.markForCheck();
    editor.on('transaction', again);
    inject(DestroyRef).onDestroy(() => editor.off('transaction', again));
}
