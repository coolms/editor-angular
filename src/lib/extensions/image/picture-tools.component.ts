import { ChangeDetectionStrategy, Component, InjectionToken, inject, input } from '@angular/core';
import { CmsToolbarEntryDirective, CmsToolbarRowComponent } from '@coolms/core-angular';
import type { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { drawnWithEditor } from '../drawn-with-editor';

/** What the picture tools act on: the editor whose selected picture they change. */
export const PICTURE_TOOLS_DATA = new InjectionToken<{ readonly editor: Editor }>('PICTURE_TOOLS_DATA');

/** The selected picture, its position and its attributes; null when the selection is no picture. */
export function selectedPicture(editor: Editor): { pos: number; attrs: Record<string, unknown> } | null {
    const selection = editor.state.selection;
    return selection instanceof NodeSelection && selection.node.type.name === 'image'
        ? { pos: selection.from, attrs: selection.node.attrs }
        : null;
}

/**
 * The picture's own tools, while a picture is selected: its size on paper in points (the other side follows, so the
 * picture keeps its shape), its words for those who cannot see it, and Delete. The size is the one the corners set.
 */
@Component({
    selector: 'cms-picture-tools',
    standalone: true,
    imports: [CmsToolbarEntryDirective, CmsToolbarRowComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (picture(); as p) {
            <cms-toolbar-row class="pt" label="Picture" moreLabel="More picture tools" [scrolls]="scrolls()">
                <ng-template cmsToolbarEntry="size">
                    <label class="pt__label">Width
                        <input class="pt__number" type="number" min="1" step="1" aria-label="Picture width in points" data-test="picture-width"
                               [value]="p.attrs['width'] ?? ''" (change)="resize('width', $any($event.target).value)" /> pt</label>
                </ng-template>
                <ng-template cmsToolbarEntry="size">
                    <label class="pt__label">Height
                        <input class="pt__number" type="number" min="1" step="1" aria-label="Picture height in points" data-test="picture-height"
                               [value]="p.attrs['height'] ?? ''" (change)="resize('height', $any($event.target).value)" /> pt</label>
                </ng-template>
                <ng-template cmsToolbarEntry="delete">
                    <button type="button" class="pt__btn" title="Delete picture" aria-label="Delete picture" data-test="picture-delete" (click)="remove()">
                        <i class="bi bi-trash" aria-hidden="true"></i>
                    </button>
                </ng-template>
                <ng-template cmsToolbarEntry="words">
                    <label class="pt__label">Alt text
                        <input class="pt__text" type="text" maxlength="250" aria-label="Alt text" data-test="picture-alt"
                               [value]="p.attrs['alt'] ?? ''" (change)="setAlt($any($event.target).value)" /></label>
                </ng-template>
            </cms-toolbar-row>
        }
    `,
    styles: [`
        .pt__label { display: inline-flex; align-items: center; gap: 4px; padding-right: 8px; font-size: .8125rem; color: var(--cms-text-body); }
        .pt__number { width: 4.5rem; } .pt__text { width: 12rem; }
        .pt__number, .pt__text { height: 26px; border: 1px solid var(--cms-border); border-radius: var(--cms-radius, 6px); padding: 0 6px; font: inherit;
                                background: var(--cms-input-bg); color: var(--cms-text); }
        .pt__btn { width: 28px; height: 28px; display: inline-flex; align-items: center; justify-content: center; background: transparent;
                   border: 1px solid transparent; border-radius: var(--cms-radius, 6px); cursor: pointer; color: var(--cms-text-body); }
        .pt__btn:hover { border-color: var(--cms-border); }
    `],
})
export class PictureToolsComponent {
    /** On a phone the row is drawn sideways. */
    readonly scrolls = input(false);
    private readonly editor = inject(PICTURE_TOOLS_DATA).editor;

    constructor() {
        drawnWithEditor(this.editor);
    }

    protected picture(): { pos: number; attrs: Record<string, unknown> } | null {
        return selectedPicture(this.editor);
    }

    /** Sets one side in points; the other follows in proportion, so the picture keeps its shape. */
    resize(side: 'width' | 'height', raw: string): void {
        const picture = this.picture();
        const value = Math.round(Number.parseFloat(raw));
        if (picture === null || !Number.isFinite(value) || value < 1 || value > 2000) return;
        const width = picture.attrs['width'], height = picture.attrs['height'];
        const other: 'width' | 'height' = side === 'width' ? 'height' : 'width';
        const now = side === 'width' ? width : height, then = side === 'width' ? height : width;
        const attrs: Record<string, unknown> = { ...picture.attrs, [side]: value };
        if (typeof now === 'number' && now > 0 && typeof then === 'number') attrs[other] = Math.max(1, Math.round(then * (value / now)));
        this.update(picture.pos, attrs);
    }

    setAlt(raw: string): void {
        const picture = this.picture();
        if (picture === null) return;
        this.update(picture.pos, { ...picture.attrs, alt: raw.trim() === '' ? null : raw.trim().slice(0, 250) });
    }

    remove(): void {
        if (this.picture() !== null) this.editor.chain().focus().deleteSelection().run();
    }

    private update(pos: number, attrs: Record<string, unknown>): void {
        const tr = this.editor.state.tr.setNodeMarkup(pos, undefined, attrs);
        tr.setSelection(NodeSelection.create(tr.doc, pos));
        this.editor.view.dispatch(tr);
    }
}
