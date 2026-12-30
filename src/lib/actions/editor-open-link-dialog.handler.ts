import { Dialog, DialogRef } from '@angular/cdk/dialog';
import { Component, ChangeDetectionStrategy, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { linkMayLead, linkScheme } from '@coolms/ui-client';
import { isNodeSelection } from '@tiptap/core';
import { Selection } from '@tiptap/pm/state';
import { firstValueFrom } from 'rxjs';
import type { EditorActionContext, EditorActionHandler } from '../editor.types';

/**
 * Tiny inline dialog component for the link prompt. Lives next to the
 * handler since they're tightly coupled and adding it to the public API
 * would only invite consumers to re-skin a 3-line form. CMS tokens via
 * the existing `cms-dialog-*` global classes (no per-component styles
 * to drift).
 */
@Component({
    selector: 'coolms-editor-link-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [FormsModule],
    template: `
        <div class="cms-dialog" style="width:420px; max-width:95vw">
            <div class="cms-dialog-header">
                <span><i class="bi bi-link-45deg me-1"></i> Insert link</span>
            </div>
            <div class="cms-dialog-body" style="padding:16px">
                <label class="cms-label" for="link-url">URL</label>
                <input id="link-url" class="cms-input" type="url" autofocus
                       placeholder="https://example.com"
                       [attr.aria-invalid]="refused() === null ? null : true"
                       [attr.aria-describedby]="refused() === null ? null : 'link-url-error'"
                       [ngModel]="url()"
                       (ngModelChange)="url.set($event)"
                       (keydown.enter)="$event.preventDefault(); confirm()" />
                @if (refused(); as why) {
                    <p id="link-url-error" class="cms-field-error" role="alert" data-test="link-refused">{{ why }}</p>
                }
            </div>
            <div class="cms-dialog-footer">
                <button type="button" class="cms-btn cms-btn-sm" (click)="cancel()">Cancel</button>
                <button type="button" class="cms-btn cms-btn-sm cms-btn-primary"
                        [disabled]="url().trim() === '' || refused() !== null"
                        (click)="confirm()">Apply</button>
            </div>
        </div>
    `,
})
export class EditorLinkDialogComponent {
    private readonly dialogRef = inject<DialogRef<string | null>>(DialogRef);
    readonly url = signal('');
    /** Why the address cannot be a link: its scheme is not one a link may have. Null for one that can, or none yet. */
    readonly refused = computed(() => {
        const address = this.url().trim();
        return linkMayLead(address) ? null : `Scheme "${linkScheme(address)}:" is not allowed`;
    });

    cancel(): void { this.dialogRef.close(null); }
    confirm(): void {
        const u = this.url().trim();
        if (u !== '' && this.refused() === null) this.dialogRef.close(u);
    }
}

/**
 * Handles `editor.openLinkDialog`. Opens a CDK Dialog with a URL input;
 * on confirm, applies the `link` mark to the selection - or, with no
 * selection, gives the link under the cursor the new address, or inserts the
 * URL as visible text and links it. The cursor then stands after the link, so
 * that what is typed next follows it. A cancel changes nothing; the text has
 * the keys again either way.
 */
export class EditorOpenLinkDialogHandler implements EditorActionHandler {
    async execute(_params: Readonly<Record<string, unknown>>, ctx: EditorActionContext): Promise<void> {
        const { editor } = ctx;
        const dialog = ctx.injector.get(Dialog);
        const ref = dialog.open<string | null>(EditorLinkDialogComponent, {
            backdropClass: 'cdk-overlay-dark-backdrop',
        });
        const url = await firstValueFrom(ref.closed);
        // The text may be gone by now: a page left while the window stood open.
        if (editor.isDestroyed) return;
        const asked = editor.chain().focus();
        if (!url) {
            asked.run();
            return;
        }

        const { selection } = editor.state;
        if (selection.empty && editor.isActive('link')) {
            asked.extendMarkRange('link');
        } else if (selection.empty) {
            // As text, not as HTML: `<b>` in an address makes nothing bold.
            asked.insertContent({ type: 'text', text: url }).setTextSelection({ from: selection.from, to: selection.from + url.length });
        }
        asked.setLink({ href: url });
        // Left selected, the link would be replaced by the next key; a picture stays selected, as it was.
        if (!isNodeSelection(selection)) {
            asked.command(({ tr }) => {
                // The end of selected table cells, or of the whole text, is no place in a line: the nearest one before it.
                tr.setSelection(Selection.near(tr.doc.resolve(tr.selection.to), -1));
                return true;
            });
        }
        asked.run();
    }
}
