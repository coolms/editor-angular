import { ChangeDetectionStrategy, Component, InjectionToken, inject, input } from '@angular/core';
import { CmsToolbarEntryDirective, CmsToolbarRowComponent } from '@coolms/core-angular';
import type { Editor } from '@tiptap/core';
import {
    TABLE_MENU_GROUPS,
    currentRowHeight,
    currentRowRepeatsHeader,
    runTableCommand,
    setRowHeight,
    setRowRepeatHeader,
    type TableMenuButton,
} from './table-commands';
import { setCellBorders, setCellShading, type BorderPreset } from './cell-borders';
import { drawnWithEditor } from '../drawn-with-editor';

/** Data handed to the table tools when the editor draws them. */
export interface TableBubbleMenuData {
    readonly editor: Editor;
}

export const TABLE_BUBBLE_MENU_DATA = new InjectionToken<TableBubbleMenuData>('TABLE_BUBBLE_MENU_DATA');

/**
 * The table tools, drawn by the editor as a row under its toolbar while the
 * caret is inside a table.
 *
 * The row keeps focus + the ProseMirror
 * selection in the editor when a button is pressed -- essential so commands that
 * act on a cell-selection (`mergeCells`) or the current column (`align*`) still
 * see it. Buttons are stateless action triggers (parity with the grid / table
 * pickers); the menu shows/hides purely on table membership, not per-cell state.
 */
@Component({
    selector: 'app-table-bubble-menu',
    standalone: true,
    imports: [CmsToolbarEntryDirective, CmsToolbarRowComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <cms-toolbar-row class="tbm" label="Table" moreLabel="More table tools" [leaves]="leaves" [scrolls]="scrolls()">
            @for (tool of tools; track tool.btn.command) {
                <ng-template [cmsToolbarEntry]="tool.group">
                    <button type="button" class="tbm__btn" [class.tbm__btn--words]="tool.btn.words"
                            [title]="tool.btn.label" [attr.aria-label]="tool.btn.label"
                            (click)="run(tool.btn)">
                        <i [class]="'bi ' + tool.btn.icon"></i>@if (tool.btn.words; as words) {<span class="cms-editor__word">{{ words }}</span>}
                    </button>
                </ng-template>
            }
            <!-- A Word document's cells: their borders (which sides, how wide, what colour) and their fill. Only where a
                 document is edited: page content keeps no borders of its own. -->
            @if (forDocument) {
                <ng-template cmsToolbarEntry="borders">
                    <div class="tbm__together" data-test="table-borders">
                        <select class="tbm__select" aria-label="Borders" data-test="table-borders-preset"
                                (change)="applyBorders($any($event.target).value); $any($event.target).value = ''">
                            <option value="" selected disabled>Borders</option>
                            @for (preset of PRESETS; track preset.value) { <option [value]="preset.value">{{ preset.label }}</option> }
                        </select>
                        <select class="tbm__select" aria-label="Border width" data-test="table-borders-width"
                                (change)="lineWidth = +$any($event.target).value">
                            @for (w of WIDTHS; track w.eighths) { <option [value]="w.eighths" [selected]="w.eighths === lineWidth">{{ w.label }}</option> }
                        </select>
                        <input class="tbm__color" type="color" aria-label="Border colour" data-test="table-borders-colour"
                               [value]="'#' + lineColour" (change)="lineColour = $any($event.target).value.slice(1).toUpperCase()" />
                    </div>
                </ng-template>
                <ng-template cmsToolbarEntry="shading">
                    <label class="tbm__label" title="Cell shading">
                        <i class="bi bi-paint-bucket" aria-hidden="true"></i>
                        <input class="tbm__color" type="color" aria-label="Cell shading" data-test="table-shading"
                               value="#FFFF00" (change)="applyShading($any($event.target).value.slice(1))" />
                    </label>
                    <button type="button" class="tbm__btn" title="No shading" aria-label="No shading" data-test="table-shading-none"
                            (click)="applyShading(null)"><i class="bi bi-slash-circle" aria-hidden="true"></i></button>
                </ng-template>
            }
            <!-- A height is a NUMBER, so it cannot be one of the icon buttons
                 above however the list is arranged. Its own group, at the end,
                 beside the row controls it belongs with. Empty means "as tall
                 as the tallest cell", which is what a row does unasked. -->
            <ng-template cmsToolbarEntry="height">
                <label class="tbm__label" [title]="HEIGHT_HINT">
                    Row
                    <input class="tbm__number"
                           type="number" min="1" step="1"
                           placeholder="auto"
                           aria-label="Row height in points"
                           [value]="rowHeight() ?? ''"
                           (change)="applyRowHeight($any($event.target).value)" />
                    pt
                </label>
            </ng-template>
            <ng-template cmsToolbarEntry="height">
                <!-- A CHECKBOX, not one more icon button: it is a state the row
                     is in rather than an action, and the icon row above says
                     nothing about what is currently on. -->
                <label class="tbm__label" [title]="REPEAT_HINT">
                    <input type="checkbox"
                           aria-label="Repeat this row at the top of every page"
                           [checked]="rowRepeats()"
                           (change)="applyRowRepeat($any($event.target).checked)" />
                    Repeat
                </label>
            </ng-template>
        </cms-toolbar-row>
    `,
    styles: [`
        .tbm__together { display: inline-flex; align-items: center; gap: 4px; }
        .tbm__select { height: 28px; font: inherit; font-size: .8125rem; border: 1px solid var(--cms-border); border-radius: var(--cms-radius, 6px); background: var(--cms-surface); color: var(--cms-text-body); }
        .tbm__color { width: 28px; height: 28px; padding: 0; border: 1px solid var(--cms-border); border-radius: var(--cms-radius, 6px); background: none; cursor: pointer; }
        .tbm__btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 28px;
            height: 28px;
            padding: 0;
            background: transparent;
            border: 1px solid transparent;
            border-radius: var(--cms-radius, 6px);
            color: var(--cms-text-body);
            cursor: pointer;
            font-size: .9rem;
            line-height: 1;
        }
        .tbm__btn--words { width: auto; padding: 0 6px; gap: 6px; font-size: .8125rem; white-space: nowrap; }
        .tbm__btn:hover {
            background: color-mix(in srgb, var(--cms-accent) 12%, transparent);
            border-color: color-mix(in srgb, var(--cms-accent) 50%, transparent);
            color: var(--cms-accent-text);
        }
        .tbm__label {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            margin: 0;
            padding: 0 2px;
            color: var(--cms-text-muted);
            font-size: .75rem;
            white-space: nowrap;
        }
        .tbm__number {
            width: 3.5rem;
            padding: 2px 4px;
            background: var(--cms-surface);
            border: 1px solid var(--cms-border);
            border-radius: var(--cms-radius-sm, 4px);
            color: var(--cms-text-body);
            font: inherit;
        }
    `],
})
export class TableBubbleMenuComponent {
    private readonly data = inject(TABLE_BUBBLE_MENU_DATA);
    /** On a phone the row is drawn sideways. */
    readonly scrolls = input(false);
    /** What leaves a row without room, the rare first; adding and deleting rows and columns stays longest. */
    protected readonly leaves = ['height', 'align', 'cells', 'shading', 'borders', 'table'];
    protected readonly tools = TABLE_MENU_GROUPS.flatMap(({ key, buttons }) => buttons.map((btn) => ({ group: key, btn })));

    /** Whether a document is edited here (its paragraph format is kept): only then do cells keep borders and fill. */
    protected readonly forDocument = this.data.editor.extensionManager.extensions.some(e => e.name === 'cmsParagraphFormat');
    protected readonly PRESETS: readonly { value: BorderPreset; label: string }[] = [
        { value: 'all', label: 'All borders' }, { value: 'outside', label: 'Outside borders' }, { value: 'inside', label: 'Inside borders' },
        { value: 'none', label: 'No borders' }, { value: 'top', label: 'Top border' }, { value: 'right', label: 'Right border' },
        { value: 'bottom', label: 'Bottom border' }, { value: 'left', label: 'Left border' },
    ];
    /** Word's widths, in eighths of a point. */
    protected readonly WIDTHS: readonly { eighths: number; label: string }[] = [
        { eighths: 2, label: '1/4 pt' }, { eighths: 4, label: '1/2 pt' }, { eighths: 6, label: '3/4 pt' }, { eighths: 8, label: '1 pt' },
        { eighths: 12, label: '1 1/2 pt' }, { eighths: 18, label: '2 1/4 pt' }, { eighths: 24, label: '3 pt' },
    ];
    protected lineWidth = 4;
    protected lineColour = '000000';

    constructor() {
        drawnWithEditor(this.data.editor);
    }

    protected applyBorders(preset: string): void {
        if (!this.PRESETS.some(p => p.value === preset)) return;
        setCellBorders(this.data.editor, preset as BorderPreset, { eighths: this.lineWidth, color: this.lineColour, kind: 'single' });
    }

    protected applyShading(colour: string | null): void {
        setCellShading(this.data.editor, colour === null ? null : colour.toUpperCase());
    }

    /**
     * Said in the tooltip rather than left to be discovered: a stated height is
     * a FLOOR, which is what Word's default `atLeast` rule means. An author who
     * expects it to clip needs to know it will not.
     */
    protected readonly HEIGHT_HINT =
        'Minimum row height in points. The row still grows for content that needs more. Empty fits the content.';

    /**
     *  MEASURED, both halves, because the first two things written here were
     * wrong in opposite directions. `paginateFlow` really does repeat the row,
     * so the canvas reserves its height at the top of every page -- unticking
 * this moved the page gaps by exactly one row (256px -> 220px,). What
     * it does NOT do is paint the row into that space, because the repeat is a
     * layout result and the canvas draws the author's document.
     *
     * Saying "the canvas ignores it" would contradict a page that visibly moved;
     * saying "it draws it" would contradict the blank band.
     */
    protected readonly REPEAT_HINT =
        'Repeat this row at the top of every page in Word. The canvas leaves room for it but does not draw it.';

    run(btn: TableMenuButton): void {
        runTableCommand(this.data.editor, btn.command);
    }

    /** The caret's row height, for the input to show. */
    protected rowHeight(): number | null {
        return currentRowHeight(this.data.editor);
    }

    protected applyRowHeight(raw: string): void {
        const points = Number.parseFloat(raw);

        setRowHeight(this.data.editor, Number.isFinite(points) && points > 0 ? points : null);
    }

    /** Whether the caret's row repeats, for the checkbox to show. */
    protected rowRepeats(): boolean {
        return currentRowRepeatsHeader(this.data.editor);
    }

    protected applyRowRepeat(repeat: boolean): void {
        setRowRepeatHeader(this.data.editor, repeat);
    }
}
