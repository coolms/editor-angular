import {
    AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, Injector,
    OnDestroy, ViewChild, ViewEncapsulation, computed, effect, inject, input,
    contentChildren, linkedSignal, model, output, signal, untracked, viewChild,
} from '@angular/core';
import { NgComponentOutlet, NgTemplateOutlet } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Editor, type Extension } from '@tiptap/core';
import { catchError, firstValueFrom, of } from 'rxjs';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import {
    ContentAdapter, EDITOR_MANIFEST_PROVIDER, EDITOR_TRANSLATE,
    EditorActionContext, EditorProfileManifest, EditorToolbarNodeManifest,
} from './editor.types';
import { TABLE_BUBBLE_MENU_DATA, TableBubbleMenuComponent } from './extensions/table/table-bubble-menu.component';
import { createPictureIntake } from './extensions/image/picture-intake-extension';
import { PICTURE_TOOLS_DATA, PictureToolsComponent, selectedPicture } from './extensions/image/picture-tools.component';
import { FORM_FIELD_EDIT_EVENT, FormFieldEditEventDetail } from './extensions/form-field/form-field-node-view';
import { KEPT_REMOVE_EVENT, KeptFragmentGuard, KeptFragmentInlineNode, KeptFragmentNode, type KeptRemoveRequest } from './extensions/kept-fragment/kept-fragment-nodes';
import { createDragHandle } from './extensions/drag-handle/drag-handle-extension';
import Underline from '@tiptap/extension-underline';

import { CoolmsTextStyle, TextStyleAttributes } from './text-style-mark';
import { InheritedRunValuesExtension, parseInherited, type InheritedRunValues } from './inherited-run-values';
import { DocumentImageNode } from './extensions/image/document-image-node';
import { FootnoteReferenceNode } from './extensions/footnote/footnote-reference-node';
import { createNoteNumbers, noteMarksOf, noteNumbersKey, renumbered, type DocumentNoteNumbering, type NoteMark } from './extensions/footnote/note-numbers';
import { SectionBreakNode } from './extensions/page-break/section-break-node';
import { PageFieldNode } from './extensions/page-field/page-field-node';
import { CmsParagraphFormatExtension } from './extensions/paragraph-format/paragraph-format-extension';
import { paragraphSpacing } from './extensions/paragraph-format/paragraph-spacing';
import { stylesById, type DocumentParagraphStyle } from './extensions/paragraph-format/style-look';
import { styleEntriesOf } from './style-entries';
import { CmsKeptFormat, CmsKeptRunFormat } from './extensions/kept-format/kept-format';
import { alignFromStyleAt, CmsTextAlignExtension } from './extensions/align/text-align-extension';
// From core, not from the kit: the kit imports this package's editor for
// its richtext field, so a kit import here would close a cycle and neither
// could be a package.
import {
    CmsToolbarTabComponent, CmsToolbarTabsComponent,
    CmsEditorStatusbarComponent, CmsLoaderComponent, CmsSidePanelComponent, CmsSidePanelPictureDirective, CmsToolbarEntryDirective,
    CmsToolbarRowComponent, FloatingMenus, SidePanelKeeper,
} from '@coolms/core-angular';
import {
    followPagePinch, scrollAfterPinch, SIDE_PANEL_RANGE, stepZoom, type PinchCame, type PinchDrawn, type PinchedPage, type SidePanelState, type ZoomRange,
} from '@coolms/ui-client';
import { createPasteCleanup } from './extensions/paste-cleanup/paste-cleanup-extension';
import { buildSlashItems } from './extensions/slash-menu/slash-command-filter';
import { createSlashMenu } from './extensions/slash-menu/slash-menu-extension';
import type { SlashCommandItem } from './extensions/slash-menu/slash-menu-types';
import { EditorActionRegistry } from './registry/editor-action-registry';
import { ZOOM_MAX, ZOOM_MIN, fitZoomFor } from './fit-zoom';
import { CmsEditorToolDirective } from './editor-tool.directive';
import { createHeldText } from './extensions/held-text/held-text-extension';
import { leftOut } from './left-out';
import { documentTabs, NARROW_PX, toolbarEntries, type ToolbarEntry } from './toolbar-entries';
import { EditorExtensionRegistry } from './registry/editor-extension-registry';
import { linkAsRead } from './extensions/link/cms-link';
import { uniqueByName } from './registry/unique-by-name';
import type { BorderStyle, FontCatalogue } from '@coolms/document-engine';
import { faceIsLoaded, loadDocumentFonts, loadFontManifest } from './pagination/document-fonts';
import { blockAt, heightOf, type PlaceInText } from './pagination/place-in-text';
import { defaultTabPx, parseTabTokens } from './pagination/tab-stops';
import { lineDropKey } from './pagination/line-drops';
import { tabWidthKey, tabWidthsFrom } from './pagination/tab-widths';
import { tableFloatPageKey } from './extensions/table/table-float-plugin';
import {
    drawnHeightPx, floatDrawing, floatPushPx, pageAnchoredDownPx, sharedRoom, textAnchoredDownPx, textBand, type FloatOnPage,
    type FloatPage, type LineOnPage, type TextBand,
} from './extensions/table/table-float';
import { floatTableAt, floatsOfPages, flowBlocksFromDoc, fontFamiliesIn, pageOpensAt, rowPositionOf, tablesBeside, type BlockBox, type PictureSize, type TabSource } from './pagination/flow-blocks';
import { alignPages } from './pagination/align-pages';
import { atFullSize } from './pagination/measure-at-full-size';
import { pageInView, type PagesSeen } from './pagination/page-in-view';
import {
    createPagination, lineBoxesFrom, lineBoxKey, paginationKey, type PageGap,
} from './pagination/pagination-extension';
import { repeatedHeadersOf, type RepeatedHeader } from './pagination/repeated-headers';
import { loadPaginationEngine, paginationEngine } from './pagination/engine';

/** What a tool of the "..." menu does to the words at the caret, once or several times: the menu stays for the next one. */
const WORKS_ON_WORDS = /^(tiptap|cmsTextAlign|paragraph)\./;

/**
 * Paper dimensions for the paged canvas, as CSS lengths with the
 * orientation already applied. Produced by `PageSizeResolver::sheetGeometry()`
 * from the SAME array the DOCX renderer hands PHPWord, so the sheet on screen
 * and the paper in the file are the same numbers in different units.
 */
export interface PageGeometry {
    readonly width:  string;
    readonly height: string;

    /**
     * The document's OWN margins, as CSS lengths, or absent for Word's default.
     *
     * The canvas used to write on a fixed 20mm frame whatever the file said, so
     * a document with one-inch margins paginated on screen against a writing
     * width 9mm wider than the one the .docx gives it -- a difference that is
     * nothing on a page and a whole line by the end of a long one. Absent still
     * means 20mm, because page content and templates have no margins to state
     * and their pagination must not move.
     */
    readonly margins?: PageMargins;
}

/** The four sides of the writing frame, as CSS lengths. */
export interface PageMargins {
    readonly top:    string;
    readonly right:  string;
    readonly bottom: string;
    readonly left:   string;
}

/** Breathing room either side of the sheet when it is scaled to fit. */
const SHEET_GUTTER_PX = 32;


/** Workspace visible between two sheets -- the gap that makes them two. */
const SHEET_GAP_PX = 24;

/** What a person does first when they begin to use the editor. */
const MOVES = ['pointerdown', 'touchstart', 'wheel', 'keydown'];

/**
 * The paged canvas writes in the DOCUMENT's font, not the interface's.
 *
 * Carlito is metric-compatible with Calibri, Word's default, and is the same
 * file the engine measures and the renderer embeds. Three copies of one font
 * is what makes the page boundaries on screen the boundaries in the .docx; a
 * UI font here would look tidy and paginate differently.
 */
const DOCUMENT_FONT_FAMILY = 'Carlito';

/** How many of the parts a text would lose are named; the rest is a number. */
const LOSSES_SAID = 5;

/** 11pt, Word's default body size, in the millimetre-free unit CSS wants. */
const DOCUMENT_FONT_SIZE = '11pt';

/** Word's default margin, and the padding the writing column already uses. */
const PAGE_MARGIN = '20mm';

/**
 * The frame a document that states no margins is written on.
 *
 *  The ONE place `20mm` is written. It used to appear three times -- this
 * constant, the sheet's `padding`, and the page break's full-bleed negative
 * margin -- which is fine until a document brings margins of its own and only
 * two of the three learn about them. All three now read the custom properties
 * `applyGeometry()` writes, and this is what they hold when the host hands over
 * no margins.
 */
const DEFAULT_PAGE_MARGINS: PageMargins = {
    top: PAGE_MARGIN, right: PAGE_MARGIN, bottom: PAGE_MARGIN, left: PAGE_MARGIN,
};

/** The custom property each side's margin rides on, for the sheet CSS. */
const PAGE_MARGIN_PROPERTIES: Readonly<Record<keyof PageMargins, string>> = {
    top: '--cms-page-margin-top',
    right: '--cms-page-margin-right',
    bottom: '--cms-page-margin-bottom',
    left: '--cms-page-margin-left',
};

/**
 * The frame this paper is written on: the document's own margins, or Word's
 * default when it states none.
 *
 *  The ONE place that fallback happens. The sheet's padding and the
 * paginator's measurements both come through here, and a document that got its
 * own margins in one and the default in the other would be laid out by the
 * browser to a width the engine did not measure -- which is a line that fits on
 * screen and not in the file, once per page, compounding.
 */
export function pageMarginsOf(geometry: PageGeometry): PageMargins {
    return geometry.margins ?? DEFAULT_PAGE_MARGINS;
}

/**
 * Public component that mounts a Tiptap editor and renders the toolbar
 * declared by the backend's editor manifest. Component contract:
 *
 *   profile           required -- names the profile (manifest key). Mirrors
 *                     PHP `EditorProfile` resolution: 'simple', 'standard',
 *                     'full', 'admin', 'comment', or any custom YAML.
 *   content (model)   two-way bound editor content. The component owns the
 *                     storage shape via `contentAdapter` (default: HTML
 *                     identity) so consumers can pass dtmpl, markdown, etc.
 *   contentAdapter    optional storage adapter; identity HTML when null.
 *
 * The toolbar reads `manifestProvider.getProfile(profile)`, resolves Tiptap
 * extensions via `EditorExtensionRegistry`, mounts a Tiptap instance, and
 * dispatches button clicks through `EditorActionRegistry`. Per-action
 * context carries `allowedWidgets` so handlers can check policy alongside
 * the toolbar's profile-driven filter.
 *
 * Source mode is component-owned: the toolbar's `editor.toggleSourceMode`
 * handler calls back into this component to swap the Tiptap mount for a
 * `<textarea>` showing the storage form.
 */
@Component({
    selector: 'coolms-editor',
    standalone: true,
    // The loader keeps its OWN (emulated) encapsulation despite this component
    // turning encapsulation off -- its styles stay scoped to itself, which is
    // what lets it be dropped into surfaces that know nothing about each other.
    imports: [CmsEditorStatusbarComponent, CmsLoaderComponent, CmsSidePanelComponent, CmsSidePanelPictureDirective, CmsToolbarEntryDirective, CmsToolbarRowComponent, CmsToolbarTabComponent, CmsToolbarTabsComponent, NgComponentOutlet, NgTemplateOutlet],
    changeDetection: ChangeDetectionStrategy.OnPush,
    /**
     * `ViewEncapsulation.None` is required: the editor renders content via
     * Tiptap NodeViews (gridColumn resize chip, formField chip) that create
     * DOM imperatively. Imperative DOM doesn't carry the `_ngcontent-...`
     * attribute Emulated encapsulation depends on, so any rule targeting
     * NodeView-rendered classes (`.cms-grid-column`, etc.) silently failed
     * to match. Styles below are still effectively scoped because every
     * descendant selector is anchored to `.cms-editor__mount`, a class only
     * the editor's own template emits.
     */
    encapsulation: ViewEncapsulation.None,
    // Paged mode is a HOST class, not a wrapper element: with encapsulation
    // off, one class on the host gates every sheet rule below without adding a
    // box that the split-preview layout would then have to flatten too.
    host: { '[class.cms-editor--paged]': 'paged()', '[class.cms-editor--read-only]': 'fixed()', '[class.cms-editor--narrow]': 'narrow()' },
    template: `
        <div class="cms-editor">
            <!-- One tool, wherever it stands: on a tab, in a row, or in the row's "..." menu. -->
            <ng-template #oneTool let-entry>
                @switch (entry.kind) {
                    @case ('node') {
                        <button type="button"
                                class="cms-editor__btn"
                                [class.cms-editor__btn--active]="isActive(entry.node)" [class.cms-editor__btn--words]="entry.words"
                                [disabled]="sourceMode() && entry.node.id !== 'meta:source'"
                                [attr.aria-pressed]="knowsState(entry.node) ? isActive(entry.node) : null"
                                [title]="tooltip(entry.node)"
                                [attr.aria-label]="translateLabel(entry.node.label)"
                                (click)="dispatch(entry.node, $event)">
                            <i [class]="'bi ' + entry.node.icon"></i>@if (entry.words) {<span class="cms-editor__word">{{ entry.words === true ? translateLabel(entry.node.label) : entry.words }}</span>}
                        </button>
                    }
                    @case ('line') {
                        <span class="cms-editor__line" title="Line spacing">
                            <i class="bi bi-distribute-vertical" aria-hidden="true"></i>
                            <select class="cms-editor__font" aria-label="Line spacing" data-test="cms-editor-line-spacing" [disabled]="sourceMode()"
                                    (change)="setLineSpacing(entry.nodes, $any($event.target).value)">
                                @if (otherLineSpacing(entry.nodes); as other) { <option value="" selected>{{ other }}</option> }
                                @for (node of entry.nodes; track node.id) {
                                    <option [value]="node.id" [selected]="isLineSpacing(node)">{{ translateLabel(node.label) }}</option>
                                }
                            </select>
                        </span>
                    }
                    @case ('undo') {
                        <button type="button" class="cms-editor__btn" title="Undo" aria-label="Undo" data-test="cms-editor-undo"
                                [disabled]="!canStep('undo')" (click)="step('undo')">
                            <i class="bi bi-arrow-counterclockwise" aria-hidden="true"></i>
                        </button>
                    }
                    @case ('redo') {
                        <button type="button" class="cms-editor__btn" title="Redo" aria-label="Redo" data-test="cms-editor-redo"
                                [disabled]="!canStep('redo')" (click)="step('redo')">
                            <i class="bi bi-arrow-clockwise" aria-hidden="true"></i>
                        </button>
                    }
                    @case ('style') {
                        <select class="cms-editor__font" aria-label="Paragraph style" data-test="cms-editor-paragraph-style"
                                (change)="setParagraphStyle($any($event.target).value)">
                            @if (!defaultParagraphStyle()) {
                                <option value="" [selected]="!paragraphStyle()">No style of its own</option>
                            }
                            @if (paragraphStyle() && !hasParagraphStyle(paragraphStyle())) {
                                <option [value]="paragraphStyle()" selected>{{ paragraphStyle() }}</option>
                            }
                            @for (style of paragraphStyles(); track style.id) {
                                <option [value]="style.id" [selected]="paragraphStyle() === style.id">{{ style.name }}</option>
                            }
                        </select>
                    }
                    @case ('styles') {
                        <button type="button" class="cms-editor__btn cms-editor__btn--words" title="Styles" aria-label="Styles" data-test="cms-editor-styles"
                                [class.cms-editor__btn--active]="stylePanel().open" [attr.aria-pressed]="stylePanel().open"
                                (click)="side.toggle($event)">
                            <i class="bi bi-fonts" aria-hidden="true"></i><span class="cms-editor__word">Styles</span>
                        </button>
                    }
                    @case ('family') {
                        <select class="cms-editor__font"
                                aria-label="Font family"
                                [class.cms-editor__inherited]="fontFamilyInherited()"
                                (change)="setFontFamily($any($event.target).value)">
                            @if (!documentDefaults()) {
                                <option value="" [selected]="!fontFamily()">Default</option>
                            }
                            @if (fontFamily() && !fontFamilies().includes(fontFamily())) {
                                <option [value]="fontFamily()" selected>{{ fontFamily() }}</option>
                            }
                            @for (family of fontFamilies(); track family) {
                                <option [value]="family" [selected]="fontFamily() === family">{{ family }}</option>
                            }
                        </select>
                    }
                    @case ('size') {
                        <input class="cms-editor__fontsize"
                               [class.cms-editor__inherited]="fontSizeInherited()"
                               type="number" min="1" max="409" step="0.5"
                               placeholder="pt"
                               aria-label="Font size in points"
                               [value]="fontSize()"
                               (change)="setFontSize($any($event.target).value)" />
                    }
                    @case ('ink') {
                        <input class="cms-editor__fontcolor"
                               [class.cms-editor__inherited]="fontColorInherited()"
                               type="color"
                               title="Text colour"
                               aria-label="Text colour"
                               [value]="fontColor() || '#000000'"
                               (change)="setFontColor($any($event.target).value)" />
                    }
                    @case ('highlight') {
                        <input class="cms-editor__fontcolor cms-editor__highlight"
                               type="color"
                               title="Highlight"
                               aria-label="Highlight colour"
                               [value]="fontHighlight() || '#ffff00'"
                               (change)="setFontHighlight($any($event.target).value)" />
                    }
                    @case ('clear') {
                        <!-- A colour input cannot report "none", so removing a
                             font or a highlight needs its own control. -->
                        <button type="button"
                                class="cms-editor__btn"
                                title="Clear font"
                                (click)="clearFont()">
                            <i class="bi bi-eraser"></i>
                        </button>
                    }
                }
            </ng-template>

            @if (heldBack(); as why) {
                <div class="cms-editor__held" role="status" data-test="cms-editor-held">
                    <i class="bi bi-lock" aria-hidden="true"></i>
                    <span>{{ why }}</span>
                    @if (offersSource()) {
                        <button type="button" class="cms-btn cms-btn-sm" data-test="cms-editor-held-source" (click)="toggleSourceMode()">Edit the source</button>
                    }
                </div>
            }
            <!-- A document's tools stand on tabs, as in Word; those of a table and of a picture come on a tab of their own while
                 the caret is in one. A message has few tools, and they are one row. What a row has no room for opens from "..."
                 at its end, the same tool either way. -->
            @if (!fixed() && tabbed()) {
                <cms-toolbar-tabs label="Document tools" moreLabel="More tools" [(chosen)]="tab" [(folded)]="toolsHidden">
                    @for (tab of tabs(); track tab.name) {
                        <cms-toolbar-tab [name]="tab.name" [label]="tab.label" [leaves]="tab.leaves">
                            @for (entry of tab.entries; track entry.key) {
                                <ng-template [cmsToolbarEntry]="entry.group" [cmsToolbarEntryLabel]="entry.kind === 'node' ? '' : entry.says"><ng-container [ngTemplateOutlet]="oneTool" [ngTemplateOutletContext]="{ $implicit: entry }" /></ng-template>
                            }
                            @for (tool of tab.owners; track tool) {
                                <ng-template cmsToolbarEntry="owner"><ng-container [ngTemplateOutlet]="tool.template" /></ng-template>
                            }
                        </cms-toolbar-tab>
                    }
                    @if (tableRow(); as row) { <cms-toolbar-tab name="table" label="Table" contextual [tools]="tableMenu" [toolsInjector]="row" /> }
                    @if (pictureRow(); as row) { <cms-toolbar-tab name="picture" label="Picture" contextual [tools]="pictureTools" [toolsInjector]="row" /> }
                </cms-toolbar-tabs>
            } @else {
                <cms-toolbar-row class="cms-editor__toolbar" label="Formatting" moreLabel="More formatting">
                    @for (entry of toolbar(); track entry.key) {
                        <ng-template [cmsToolbarEntry]="entry.group" [cmsToolbarEntryLabel]="entry.kind === 'node' ? '' : entry.says"><ng-container [ngTemplateOutlet]="oneTool" [ngTemplateOutletContext]="{ $implicit: entry }" /></ng-template>
                    }
                </cms-toolbar-row>
            }

            <!-- The styles of the file beside the page, each with a sample of it: a press gives it to the paragraph the caret is
                 in. What tools a table or a picture brings stands over the page alone, so the panel does not move for them. -->
            <cms-side-panel #side class="cms-editor__middle" title="Styles" searchLabel="Search styles" noneLabel="No style matches"
                            [entries]="styleEntries()" [current]="paragraphStyle()" [searchable]="styleEntries().length > 12"
                            [state]="stylePanel()" (stateChange)="keepStylePanel($event)"
                            (picked)="setParagraphStyle($event.id)" (left)="backToText()">
            <ng-template cmsSidePanelPicture let-style let-mode="mode">
                <span class="cms-editor__sample" [style.font-family]="style.family" [style.font-size.px]="style.sizes[mode]"
                      [style.font-weight]="style.look?.bold ? 700 : 400" [style.font-style]="style.look?.italic ? 'italic' : 'normal'"
                      [style.color]="style.look?.color">{{ mode === 'tiles' ? 'AaBb' : 'Aa' }}</span>
            </ng-template>
            <!-- The table tools of an editor without tabs, while the caret is in a
                 table: a row under the toolbar, inside the editor, so it neither
                 covers the toolbar nor scrolls away with the page. A selected
                 picture brings its own in the same way: a footnote has no tabs. -->
            @if (!tabbed() && tableRow(); as row) {
                <div class="cms-editor__table-row">
                    <ng-container *ngComponentOutlet="tableMenu; injector: row" />
                </div>
            }
            @if (!tabbed() && pictureRow(); as row) {
                <div class="cms-editor__table-row" data-test="picture-tools">
                    <ng-container *ngComponentOutlet="pictureTools; injector: row" />
                </div>
            }

            @if (sourceMode()) {
                <textarea class="cms-editor__source"
                          [value]="content()"
                          [readOnly]="readOnly()"
                          (input)="onSourceInput($any($event.target).value)"
                          spellcheck="false"></textarea>
            } @else {
                <!-- The SCROLLER is the outer box; the mount is the canvas that
                     grows with the zoomed page. Splitting them is what lets the
                     desk padding survive on all four sides and what gives the
                     sheet layer a containing block as wide as the CONTENT
 rather than as wide as the window. -->
                <div #editorScroll class="cms-editor__scroll" (wheel)="onWheelZoom($event)">
                    <div #editorMount class="cms-editor__mount"
                         [class.cms-editor__mount--settling]="paged() && !canvasReady()"></div>
                    <!-- Covers the canvas until the first pagination lands.
                         Tiptap paints the whole document as ONE column the
                         instant it mounts, so without this the author sees the
                         text unsplit and then watches it jump onto its pages
                         once the fonts arrive and the engine runs. -->
                </div>
            }
            </cms-side-panel>

            <!-- What the editor's owner adds to the view controls, beside the zoom. -->
            <ng-template #ownersView><div class="cms-editor__view"><ng-content select="[cmsEditorView]" /></div></ng-template>

            <!-- The bottom bar, the same as the spreadsheet's: the pages at its start, the view and the zoom at its end. The
                 source has no pages and no zoom, and only the owner's view is left. -->
            @if (paged() && sourceMode()) {
                <div class="cms-editor__source-bar"><ng-container [ngTemplateOutlet]="ownersView" /></div>
            } @else if (paged()) {
                <cms-editor-statusbar class="cms-editor__statusbar" [zoom]="zoomNow()" [range]="zoomRange" [fitOffered]="true"
                                      [fitted]="zoomOverride() === null" (zoomChange)="applyZoom($event)" (fitChosen)="resetZoom()">
                    <div cmsStatusStart class="cms-editor__pager" role="group" aria-label="Page navigation">
                        <button type="button"
                                class="cms-editor__btn"
                                title="Previous page"
                                [disabled]="currentPage() <= 1"
                                (click)="goToPage(currentPage() - 1)">
                            <i class="bi bi-chevron-up"></i>
                        </button>
                        <span class="cms-editor__pager-label">
                            Page {{ currentPage() }} of {{ pageCount() }}
                        </span>
                        <button type="button"
                                class="cms-editor__btn"
                                title="Next page"
                                [disabled]="currentPage() >= pageCount()"
                                (click)="goToPage(currentPage() + 1)">
                            <i class="bi bi-chevron-down"></i>
                        </button>
                    </div>
                    <ng-container cmsStatusEnd [ngTemplateOutlet]="ownersView" />
                </cms-editor-statusbar>
            }

            <!-- Same caption as the dialog's fetch phase on purpose. These are
                 two components in two parts of the tree, so the mark is
                 remounted between them; matching the words means the only thing
                 that changes across the handover is which element is drawing it,
                 and the wait reads as one. A more precise "Laying out the
                 document" here was accurate and looked like a second load
                 starting.
                 ⚠️ A SIBLING OF THE TOOLBAR, not a child of the scroller, and
 that is the whole of the jitter it caused. The host's loader fills the
                 dialog body; this one used to fill only the scrolling area
                 BELOW the toolbar, so the two marks were centred on boxes about
                 a toolbar's height apart and the glyph visibly hopped as the
                 owner changed. Covering the toolbar as well is also the honest
                 reading of the state: nothing on it can be used yet. -->
            @if (paged() && !canvasReady()) {
                <cms-loader [overlay]="true" label="Opening the document" />
            }
        </div>
    `,
    styles: [`
        /* Host establishes a flex column that fills its parent — when the
         * parent is itself a bounded flex container (page-editor dialog
         * body), the editor expands to fill it; when the parent is a
         * regular block (RichTextFieldComponent in a form layout), flex:1
         * is a no-op and the inner mount's min-height keeps the editor
         * usable at a fixed reasonable size. With ViewEncapsulation.None,
         * the :host pseudo no longer applies — the component selector
         * matches the host element directly. */
        coolms-editor {
            display: flex;
            flex-direction: column;
            flex: 1;
            min-height: 0;
        }
        .cms-editor {
            display: flex;
            flex-direction: column;
            flex: 1;
            min-height: 0;
            border: 1px solid var(--cms-border);
            border-radius: var(--cms-radius);
            background: var(--cms-surface);
            /* The containing block for the settling cover, which now spans the
               toolbar too so it lines up with the host's own loader. */
            position: relative;
        }
        /* Above a text that is held back: why it is for reading only, and the way to its source. */
        .cms-editor__held {
            display: flex; flex-wrap: wrap; align-items: center; gap: var(--cms-space-2);
            padding: var(--cms-space-2) var(--cms-space-3);
            border-bottom: 1px solid var(--cms-info-subtle-border);
            background: var(--cms-info-subtle); color: var(--cms-text); font-size: .875rem;
        }
        .cms-editor__held > span { flex: 1 1 16rem; overflow-wrap: anywhere; }
        /* Read only: the body is shown, and no formatting is offered. */
        .cms-editor--read-only .cms-editor__toolbar {
            display: none;
        }
        .cms-editor__toolbar {
            flex: 0 0 auto;
            padding: 0 8px;
            border-bottom: 1px solid var(--cms-border);
            background: var(--cms-bg);
        }
        /* A finger's size: on a narrow screen, and in the menu of what the row has no room for. Three classes deep, or the
           tables' and pictures' own sizes, which are added later, win. */
        .cms-editor--narrow .cms-editor__toolbar { padding: 0 4px; }
        .cms-editor--narrow :is(.cms-editor__toolbar, .cms-editor__table-row, .cms-toolbar-tabs__tools) :is(.cms-editor__btn, .cms-editor__fontcolor, .tbm__btn, .pt__btn),
        .cms-toolbar-row__menu .cms-toolbar-row__menu-entry :is(.cms-editor__btn, .cms-editor__fontcolor, .tbm__btn, .pt__btn) { width: 40px; height: 40px; font-size: 1.0625rem; }
        /* In the menu a tool says its name beside its picture. */
        .cms-toolbar-row__menu .cms-toolbar-row__menu-entry :is(.cms-editor__btn, .tbm__btn, .pt__btn) { width: auto; min-width: 40px; padding: 0 8px; gap: 8px; }
        .cms-toolbar-row__menu .cms-toolbar-row__menu-entry :is(.cms-editor__btn:not(.cms-editor__btn--words), .tbm__btn:not(.tbm__btn--words), .pt__btn)::after { content: attr(title); font-size: .875rem; white-space: nowrap; }
        .cms-editor--narrow :is(.cms-editor__toolbar, .cms-toolbar-tabs__tools) :is(.cms-editor__font, .cms-editor__fontsize),
        .cms-toolbar-row__menu :is(.cms-editor__font, .cms-editor__fontsize) { height: 40px; font-size: 1rem; }
        /* With the larger letters 10.5 needs the room it had: a browser keeps some for the arrows of a number field. */
        .cms-editor--narrow :is(.cms-editor__toolbar, .cms-toolbar-tabs__tools) .cms-editor__fontsize,
        .cms-toolbar-row__menu .cms-editor__fontsize { width: 3.75rem; }
        /* Smaller letters in a box make an iPhone enlarge the whole page when it is pressed. */
        .cms-editor--narrow :is(.cms-editor__table-row, .cms-toolbar-tabs__tools) :is(.tbm__select, .tbm__number, .pt__number, .pt__text),
        .cms-toolbar-row__menu .cms-toolbar-row__menu-entry :is(.tbm__select, .tbm__number, .pt__number, .pt__text) { height: 40px; font-size: 1rem; }
        /* The table tools while the caret is in a table: the toolbar's second row, held above the scroller. */
        .cms-editor__table-row {
            flex: 0 0 auto;
            padding: 0 8px;
            border-bottom: 1px solid var(--cms-border);
            background: var(--cms-bg);
        }
        .cms-editor__font, .cms-editor__fontsize {
            height: 28px;
            padding: 0 4px;
            font-size: .8125rem;
            color: var(--cms-text);
            background: var(--cms-input-bg);
            border: 1px solid var(--cms-border);
            border-radius: var(--cms-radius-sm);
        }
        /* A name longer than the field ends in dots, not under the arrow. */
        .cms-editor__font { max-width: 8rem; text-overflow: ellipsis; }
        .cms-editor__line { display: inline-flex; align-items: center; gap: 4px; color: var(--cms-text-secondary); }
        .cms-editor__line .cms-editor__font { max-width: 5.5rem; }
        .cms-editor__fontsize { width: 3.25rem; }
        /* A value the run inherits rather than sets: shown, lighter. */
        .cms-editor__inherited { color: var(--cms-text-muted); }
        /* Stripped back to the swatch: a colour input paints its own chrome in
           every browser and would tower over the 28px buttons beside it. */
        .cms-editor__fontcolor {
            width: 28px; height: 28px; padding: 0;
            background: none; cursor: pointer;
            border: 1px solid var(--cms-border);
            border-radius: var(--cms-radius-sm);
        }
        .cms-editor__fontcolor::-webkit-color-swatch-wrapper { padding: 2px; }
        .cms-editor__fontcolor::-webkit-color-swatch { border: 0; border-radius: 2px; }
        .cms-editor__btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 28px;
            height: 28px;
            padding: 0;
            background: transparent;
            border: 1px solid transparent;
            border-radius: var(--cms-radius-sm);
            color: var(--cms-text-secondary);
            cursor: pointer;
            font-size: .875rem;
            transition: background .1s, color .1s, border-color .1s;
        }
        .cms-editor__btn--words, .cms-editor--narrow :is(.cms-editor__table-row, .cms-toolbar-tabs__tools) :is(.cms-editor__btn--words, .tbm__btn--words) { width: auto; padding: 0 6px; gap: 6px; font-size: .8125rem; white-space: nowrap; }
        .cms-toolbar-row__menu .cms-editor__word { font-size: .875rem; }
        .cms-editor__btn:hover:not(:disabled) {
            background: var(--cms-border-light);
            color: var(--cms-text);
        }
        .cms-editor__btn:disabled { opacity: .45; cursor: not-allowed; }
        .cms-editor__btn--active {
            background: var(--cms-selected-light);
            color: var(--cms-selected-text);
            border-color: var(--cms-selected);
        }
        /* The page and what stands beside it. Without paper there is no panel, and no box either. */
        .cms-editor .cms-editor__middle { flex: 1; height: auto; min-height: 0; }
        coolms-editor:not(.cms-editor--paged) :is(.cms-editor__middle, .cms-editor__middle > .cms-side-panel, .cms-editor__middle > .cms-side-panel > .cms-side-panel__page) { display: contents; }
        /* A sample of a style is written on the document's paper, whatever the theme. */
        .cms-editor__sample {
            display: flex;
            align-items: center;
            justify-content: center;
            width: 100%;
            height: 100%;
            overflow: hidden;
            white-space: nowrap;
            line-height: 1;
            border-radius: var(--cms-radius-sm);
            background: var(--cms-paper);
            color: var(--cms-paper-text);
        }
        .cms-editor__mount,
        .cms-editor__source {
            /* flex:1 lets us claim every remaining pixel from the host's
             * column. min-height:200px is the fallback so the editor stays
             * usable even when the parent doesn't bound height (compact
             * dynamic-form fields rendered through RichTextFieldComponent). */
            flex: 1;
            min-height: 200px;
            padding: 12px 16px;
            font-size: .9375rem;
            line-height: 1.6;
            overflow-y: auto;
        }
        .cms-editor__source {
            border: none;
            outline: none;
            font-family: var(--cms-font-mono, monospace);
            background: var(--cms-surface);
            color: var(--cms-text);
            /* Match the visual mount: scroll inside, no manual resize handle
             * (the host's flex layout already governs vertical sizing). */
            resize: none;
            width: 100%;
            box-sizing: border-box;
        }
        /* Positioned ancestor for the drag handle, which the DragHandleController
         * appends to this element and places in the left padding gutter. */
        .cms-editor__mount { position: relative; }
        /* Invisible to layout unless the canvas is PAGED: the inline editor
           keeps the mount as a direct flex child of the column exactly as
           before, so wrapping it costs that mode nothing. */
        .cms-editor__scroll { display: contents; }
        /* Hidden rather than merely covered: the loader's own surface would sit
           over it, but a transparent canvas underneath still shows through the
           dialog's edges while the document reflows. Visibility keeps the box
           in the layout so the pagination measures the real geometry — display
           none would give it a zero-height surface to paginate. */
        .cms-editor__mount--settling { visibility: hidden; }

        /* -- Page navigator ------------------------------------------ */
        .cms-editor__pager {
            display: flex;
            align-items: center;
            gap: 2px;
        }
        .cms-editor__statusbar { flex: 0 0 auto; }
        .cms-editor__source-bar {
            display: flex;
            justify-content: flex-end;
            flex: 0 0 auto;
            padding: 4px 8px;
            border-top: 1px solid var(--cms-border);
            background: var(--cms-surface);
        }
        .cms-editor__view { display: flex; align-items: center; }
        .cms-editor__pager-label {
            font-size: .8125rem;
            color: var(--cms-text-muted);
            white-space: nowrap;
            padding: 0 4px;
        }

        /* -- Paged canvas: the "Word look" ---------------------------
         * Gated on the host class, so every other editor surface is untouched.
         * The mount stops being the writing surface and becomes the WORKSPACE
         * the sheet sits on — hence the grey background and the symmetric
         * gutter replacing its text padding. */
        .cms-editor--paged .cms-editor__mount {
            /* The workspace, not the writing surface. Darker than the sheet on
             * purpose: if the two differ by too little the page edge reads as a
             * rendering artefact rather than as paper.
             *
             * Was the literal #e4e6ea, which --cms-desk still resolves to in
             * light mode; the token exists so the desk can go dark while the
             * paper stays white. NO BACKTICKS IN HERE.
             *
 * The colour itself moved to .cms-editor__scroll — the
             * mount is now only as tall as its content, so a desk painted here
             * would stop short of the pane whenever the document is short. */
            /* Was 20px 0 — vertical only, so the page ran edge to edge and read
             * as BEING the editor rather than as paper lying on a desk. A word
             * processor shows desk on all four sides; without the side gutters
             * the top gap alone looks like a rendering gap rather than a
             * margin, which is what "the top indent is missing" was describing.
             * fitSheet() subtracts this, or the zoom would size the page to a
             * width the padding does not leave it.
             *
             * Held in a variable because the SHEET LAYER has to match it — see
             * .cms-editor__sheets below. Two literals would drift and the paper
             * would part company with its own text. */
            --cms-desk-pad-y: 32px;
            --cms-desk-pad-x: 24px;
            padding: var(--cms-desk-pad-y) var(--cms-desk-pad-x);
        }
        .cms-editor--paged .cms-editor__mount .ProseMirror {
            width: var(--cms-page-width);
            min-height: var(--cms-page-height);
            /* The page is laid out at 100% and its zoom draws the finished
             * page larger or smaller. The zoom of CSS lays it out anew: lines
             * snap to other pixels, and a table came out taller at one zoom
             * than at another. A transform leaves the box of 100% behind, so
             * the margins below take off, or add, what the drawn page has less
             * or more of: the desk scrolls exactly as far as the pages go.
             * The floating tables have to be the text's own for that: else
             * the desk holds them, as high as they are at 100%, and goes on
             * far under the last of the small pages.
             * NO BACKTICKS IN HERE: this is a JS template literal. */
            display: flow-root;
            transform: scale(var(--cms-page-zoom, 1));
            transform-origin: 0 0;
            /* The DOCUMENT's own margins, written to the host by the geometry
             * effect and defaulting to Word's 20mm there. This is the reason
             * the sheet is measured in millimetres rather than pixels: the
             * width an author writes to is the width the .docx gives them, and
             * a fixed frame made that true for one margin setting only. */
            padding: var(--cms-page-margin-top) var(--cms-page-margin-right)
                     var(--cms-page-margin-bottom) var(--cms-page-margin-left);
            /* In the middle of the desk as it is drawn; the sheets below stand on the same corner. */
            margin: 0
                    calc(var(--cms-page-width) * (var(--cms-page-zoom, 1) - 1))
                    calc(var(--cms-paper-height, var(--cms-page-height)) * (var(--cms-page-zoom, 1) - 1))
                    max(0px, (100% - var(--cms-page-width) * var(--cms-page-zoom, 1)) / 2);
            box-sizing: border-box;
            /* TRANSPARENT. This column used to BE the sheet, which
             * is why three pages of content drew one endless page with grey
             * bars across it — the break was decoration on a single sheet that
             * simply kept growing. The paper is now a stack of real boxes
             * behind the text (.cms-editor__sheet), one per page, and a break
             * stretches to push what follows onto the next one. */
            background: transparent;
            box-shadow: none;
            position: relative;
            z-index: 1;
            /* Both numbers are set by repaginate() from the FONT FILE, so the
             * line height the browser uses is the one the engine computed.
             * Leaving it to 'normal' lets the browser pick from a different
             * metric table, and the two disagree by a fraction that becomes a
             * whole line somewhere down a long document. */
            /* Registered at runtime from the same bytes the engine measures
             * (see pagination/document-fonts.ts) under EVERY name the manifest
             * substitutes -- so both names below paint the vendored face, and a
             * machine with its own Carlito or its own Calibri still gets ours.
             * NO BACKTICKS IN HERE: this is a JS template literal. */
            font-family: Carlito, Calibri, sans-serif;
            /* A space at the end of a line hangs over the edge, as in Word and
             * as the engine counts a line. The editor library asks for
             * break-spaces, by which that space must fit too: a word that just
             * fits went to the next line, and the page and the engine broke
             * the paragraph apart. */
            white-space: pre-wrap;
            font-size: var(--cms-doc-size, 11pt);
            line-height: var(--cms-doc-line, normal);
            /* A faux bold has different advance widths than the real bold
             * face, so the measurement would describe a font nobody sees. */
            font-synthesis: none;
        }

        /* The line spacing a paragraph states, until the layout has measured
         * its line (the rule after this one). */
        .ProseMirror [data-stated-line] {
            line-height: var(--cms-stated-line);
        }

        /* The line box the ENGINE computed, drawn.
         *
         * Set per block by repaginate(), which is also what puts the attribute
         * there -- so this reaches exactly the blocks whose number the engine
         * produced and nothing else. A table cell's paragraphs are not among
         * them yet and keep what they had.
         *
         * MEASURED with tools/line-box-probe.html at 11pt, px, against the
         * engine's max(ascender+lineGap) + max(-descender):
         *
         *     treatment                       Carlito  Carlito+Mono  Serif+Mono
         *     engine                           17.904       18.369      18.097
         *     line-height: normal (before)     17.600       18.400      18.400
         *     H on the block only              17.900       19.975      19.700
         *     H on block AND runs              17.900       19.975      19.700
         *     runs at 0, block at H            17.900       18.375      18.100
         *
         * The zeroing is the whole trick, and it is not a hack. CSS gives every
         * inline box the stated height by splitting the leading HALF above and
         * HALF below ITS OWN content area, so two faces on one line sit at
         * different offsets and their union is ~1.6px taller than either.
         * Zeroing the runs takes them out of that union and leaves the block's
         * own strut, which is exactly H.
         *
         * Glyphs still paint outside a zero-height inline box -- that is normal
         * inline overflow -- and they cannot collide, because H is by
         * construction tall enough for the tallest face on the line.
         *
         * The caret is unaffected: Chrome measures a Range from the text's
         * CONTENT AREA, not from its inline box. Measured at 16.800px either
         * way. NO BACKTICKS IN HERE: this is a JS template literal. */
        .ProseMirror [data-cms-line-box] {
            line-height: var(--cms-line-box);
        }
        /* A tab drawn at the room the layout gave it, up to its stop: the box
         * holds the width, tab-size 0 takes the browser's own advance away. A
         * leader fills the room along the baseline, as Word draws it. The box
         * has a height of its own, from 1em above the baseline to 0.2em below
         * it, and its margins take that height away again, so it never makes
         * its line higher, however tight the line is. */
        .ProseMirror .cms-tab {
            display: inline-block;
            height: 1.2em;
            margin: -1em 0 -0.2em;
            tab-size: 0;
            white-space: pre;
            overflow: hidden;
            vertical-align: baseline;
        }
        .ProseMirror .cms-tab--dot { background: radial-gradient(circle, currentColor 0.06em, transparent 0.07em) 0 85% / 0.33em 0.25em repeat-x; }
        .ProseMirror .cms-tab--middleDot { background: radial-gradient(circle, currentColor 0.06em, transparent 0.07em) 0 55% / 0.33em 0.25em repeat-x; }
        .ProseMirror .cms-tab--hyphen { background: linear-gradient(90deg, currentColor 55%, transparent 55%) 0 70% / 0.5em 0.06em repeat-x; }
        .ProseMirror .cms-tab--underscore { background: linear-gradient(currentColor, currentColor) 0 95% / 100% 0.06em no-repeat; }
        .ProseMirror .cms-tab--heavy { background: linear-gradient(currentColor, currentColor) 0 95% / 100% 0.12em no-repeat; }
        /* The room above a line the layout moved below two floating tables. */
        .ProseMirror .cms-line-drop {
            display: block;
            pointer-events: none;
            user-select: none;
        }
        /* Every DESCENDANT, though inheritance would carry it anyway: a bold
         * run is a span inside a strong, and stating it once here is cheaper to
         * read than a rule that relies on the cascade to reach the inner one. */
        .ProseMirror [data-cms-line-box] * {
            line-height: 0;
        }
        /* ...except the page gap, which is a BLOCK widget inside the paragraph
         * it splits. Zeroing it would collapse the thing whose whole job is to
         * be a measured height. */
        .ProseMirror [data-cms-line-box] .cms-page-gap {
            line-height: normal;
        }
        /* ...and a tab, whose box is no part of its line: the caret in it
         * stands at the height of the text beside it. */
        .ProseMirror [data-cms-line-box] .cms-tab {
            line-height: 1.2;
        }

        /* The page gap: what pushes the content that overran a page onto the
         * next one. A ProseMirror widget decoration, so it is never part of the
         * document, never copied, and never somewhere the caret can land.
         * display:block is what makes it split a PARAGRAPH -- the line ends at
         * the gap and the rest of the text continues below it.
         *
         *  TWO shapes, because a table cannot hold the first one. Between
         * two rows a block is hoisted out of the table by the parser, and a
         * block inside one CELL grows that cell alone. So inside a table the
         * gap IS a row. */
        .cms-editor--paged .cms-editor__mount .ProseMirror .cms-page-gap {
            pointer-events: none;
            user-select: none;
        }
        .cms-editor--paged .cms-editor__mount .ProseMirror div.cms-page-gap {
            display: block;
            width: 100%;
        }
        /* Inside a table the gap is a ROW, and its height lives on the cell.
         * The cell has to lose everything an authored cell has -- the dashed
         * border, the padding and the 32px floor -- or the gap would draw a
         * box in the seam and could never be shorter than that floor.
         * NO BACKTICKS IN HERE: this is a JS template literal. */
        .cms-editor--paged .cms-editor__mount .ProseMirror tr.cms-page-gap > td {
            border: 0;
            padding: 0;
            min-width: 0;
            min-height: 0;
        }

        /* The paper. Absolutely positioned inside the scrolling mount so it
         * scrolls with the text, and scaled identically so both layers share
         * one coordinate system — repaginate() measures in the text's space
         * and positions in this one. */
        .cms-editor--paged .cms-editor__sheets {
            position: absolute;
            /* The paper has to start where the TEXT starts. This layer is
             * absolutely positioned, so it resolves against the mount's PADDING
             * BOX and ignored the desk padding the ProseMirror obeys — leaving
             * the sheets sitting a padding's worth ABOVE their own text. The
             * white page then touched the toolbar, which is what "the top
             * indent is missing" looked like, and every line sat that far too
             * low inside its page. */
            top: var(--cms-desk-pad-y, 0px);
            left: max(var(--cms-desk-pad-x, 0px), (100% - var(--cms-page-width) * var(--cms-page-zoom, 1)) / 2);
            width: var(--cms-page-width);
            z-index: 0;
            pointer-events: none;
            transform: scale(var(--cms-page-zoom, 1));
            transform-origin: 0 0;
        }
        /* A table in the flow starts below the floating tables before it, or beside one that leaves it room: as Word
         * does, where the layout engine counts it. Beside one it is still held below those on its other side, else it
         * would go up beside the last of them. */
        .cms-editor--paged .ProseMirror > table:not([data-floating]):not([data-beside-float]),
        .cms-editor--paged .ProseMirror > .tableWrapper:not([data-floating]):not([data-beside-float]) {
            clear: both;
        }
        .cms-editor--paged .ProseMirror > [data-beside-float=right] {
            clear: left;
        }
        .cms-editor--paged .ProseMirror > [data-beside-float=left] {
            clear: right;
        }
        /* A floating table keeps the clear space its file states (the float's own margins) and none of its own: the
         * table's .5em/.75em drew it 7px below where the layout put it, and made it count 18px taller than it is
         * (dessert.docx; Word and OnlyOffice give these tables no space beyond their gap). */
        .cms-editor .ProseMirror table[data-floating],
        .cms-editor .ProseMirror [data-floating] > table,
        .cms-editor .ProseMirror table[data-from-file],
        .cms-editor .ProseMirror [data-from-file] > table {
            margin: 0;
        }
        .cms-editor--paged .cms-editor__sheet {
            position: absolute;
            left: 0;
            width: 100%;
            /* PAPER, not a themed surface. This was --cms-surface, which was
             * white when there was one theme and navy the moment dark mode
             * shipped: the page vanished into the workspace and the document
             * could not be read. NO BACKTICKS IN HERE. */
            background: var(--cms-paper);
            box-shadow: 0 1px 4px rgba(0, 0, 0, .18);
        }
        /* The body text sits ON that paper, so it takes the paper's foreground
         * rather than the admin's --cms-text, which inverts with the theme. */
        .cms-editor--paged .cms-editor__mount .ProseMirror {
            color: var(--cms-paper-text);
        }
        /* What a paragraph, heading or character-styled run inherits, as the
           server resolved it; a run's own inline style on the element wins. */
        .cms-editor__mount .ProseMirror [data-inherited] {
            font-family: var(--cms-inherited-font-family);
            font-size: var(--cms-inherited-font-size);
            color: var(--cms-inherited-color);
            font-weight: var(--cms-inherited-font-weight);
            font-style: var(--cms-inherited-font-style);
        }
        /* A block Word resolves as not bold or not italic shows so, a heading included. */
        .cms-editor__mount .ProseMirror :is(p, h1, h2, h3, h4, h5, h6)[data-inherited] {
            font-weight: var(--cms-inherited-font-weight, 400);
            font-style: var(--cms-inherited-font-style, normal);
        }
        /* A note's mark shows the number the file gives it (note-numbers.ts), never the id in the markup. Its size and
           its rise are those the layout and the drawn page have; a page's stylesheet often moves every sup up by itself,
           which would raise it twice. NO BACKTICKS IN HERE: this is a JS template literal. */
        .cms-editor__mount .ProseMirror :is(sup[data-footnote], .cms-kept-note) {
            position: relative;
            top: 0;
            font-size: .58em;
            line-height: 0;
            vertical-align: .681em;
        }
        .cms-editor__mount .ProseMirror :is(sup[data-footnote], .cms-kept-note)::before {
            content: attr(data-note-number);
        }
        .cms-editor__mount .ProseMirror :is(sup[data-footnote], .cms-kept-note).ProseMirror-selectednode {
            outline: 2px solid var(--cms-accent);
            outline-offset: 1px;
        }
        /* An endnote's Remove stands over its number while that is selected, and takes no room in the line. */
        .cms-editor__mount .ProseMirror .cms-kept-note .cms-kept__remove { display: none; }
        .cms-editor__mount .ProseMirror .cms-kept-note.ProseMirror-selectednode .cms-kept__remove {
            display: block;
            position: absolute;
            z-index: 1;
            bottom: calc(100% + 1rem);
            left: 50%;
            transform: translateX(-50%);
            min-width: 2rem;
            min-height: 2rem;
            border: 1px solid var(--cms-border);
            border-radius: var(--cms-radius);
            background: var(--cms-surface);
            color: var(--cms-text);
            font-size: 1rem;
        }
        /* A page number is one piece. Where the file has no number for it yet, it is still seen. */
        .cms-editor__mount .ProseMirror span[data-page-field]:empty::before { content: '#'; }
        .cms-editor__mount .ProseMirror span[data-page-field].ProseMirror-selectednode {
            outline: 2px solid var(--cms-accent);
            outline-offset: 1px;
        }
        /* The mount's own scrollbar is the workspace scrollbar now; keep the
         * sheet from being clipped when the paper is wider than the pane. */
        /* The SCROLLER owns the overflow and the desk; the mount owns the
           padding and grows with the page. Splitting them fixes three things at
 once: a scroll container's padding-right and padding-bottom
           are not honoured for overflowing content, so the desk vanished on
           those sides the moment the page was zoomed past the pane — and an
           absolutely-positioned layer resolves against the CLIENT box, so the
           sheets centred on the window while the text centred on the content
           and the two drifted apart by hundreds of pixels at high zoom. */
        .cms-editor--paged .cms-editor__scroll {
            display: flex;
            flex-direction: column;
            /* The loader overlays THIS box, so it has to be the positioned
               ancestor — otherwise it would cover the whole editor including
               the toolbar. */
            position: relative;
            flex: 1;
            min-height: 200px;
            overflow: auto;
            /* One finger scrolls the desk; two are the editor's (see pinchedPage), never the browser's zoom of the whole page. */
            touch-action: pan-x pan-y;
            /*  Load-bearing since the fit began MAGNIFYING. The fit is
               computed from this box's clientWidth, and a scrollbar that comes
               and goes changes that by ~15px -- so a page scaled to fill can
               summon the scrollbar, which narrows the pane, which shrinks the
               page, which dismisses the scrollbar, forever. Reserving the
               gutter on BOTH edges takes the scrollbar out of the measurement
               and keeps the sheet centred while it is there. */
            scrollbar-gutter: stable both-edges;
            background: var(--cms-desk);
        }
        .cms-editor--paged .cms-editor__mount {
            flex: none;
            overflow: visible;
            /* Grows to the zoomed page plus its desk, never narrower than the
               pane — which is what makes the padding real on every side and
               gives the sheet layer a full-content-width containing block. */
            width: max-content;
            min-width: 100%;
            box-sizing: border-box;
            background: transparent;
        }

        /* On paper a break is not something you SEE — it is the reason the next
         * paragraph is on the next sheet. So it draws nothing: repaginate()
         * gives it exactly the height needed to fill out the current page, clear
         * the gap, and land the following content inside the next page's top
         * margin. Full-bleed negative margins so that height spans the paper. */
        /* Specificity note, NO BACKTICKS IN HERE (this is a JS template
         * literal): the base look is written three classes deep, under the
         * mount and the ProseMirror surface. A two-class paged override loses
         * to it, which is why the dashed rule stayed on the paper. Match the
         * depth rather than reach for !important. */
        /* A kept fragment: what the editor cannot edit, as a locked chip naming it (no backticks in here). */
        .cms-editor__mount .ProseMirror .cms-kept {
            display: flex;
            align-items: center;
            gap: 6px;
            margin: 4px 0;
            padding: 4px 8px;
            border: 1px dashed var(--cms-border);
            border-radius: var(--cms-radius);
            background: var(--cms-surface-muted);
            color: var(--cms-text-secondary);
            font-size: .8125rem;
            user-select: none;
        }
        .cms-editor__mount .ProseMirror .cms-kept.cms-kept--inline {
            display: inline-flex;
            margin: 0 2px;
            padding: 0 6px;
            vertical-align: baseline;
        }
        .cms-editor__mount .ProseMirror .cms-kept.ProseMirror-selectednode {
            outline: 2px solid var(--cms-accent);
            outline-offset: 1px;
        }
        .cms-editor__mount .ProseMirror .cms-kept__remove {
            margin-left: auto;
            border: 0;
            background: transparent;
            color: inherit;
            cursor: pointer;
            line-height: 1;
        }
        .cms-editor--paged .cms-editor__mount .ProseMirror .cms-page-break {
            /* Zero height. The engine treats an explicit break as
             * an instruction about the block that follows, not as content, so
             * anything this element occupied would be space the engine did not
             * account for — and every page after it would drift. */
            height: 0;
            overflow: hidden;
            /* Full bleed: the break's height has to span the PAPER, so it
             * cancels whatever side margins the document states. */
            margin: 0 calc(var(--cms-page-margin-right) * -1)
                    0 calc(var(--cms-page-margin-left) * -1);
            border-top: none;
            background: transparent;
            box-shadow: none;
            /* Replaced per break by repaginate(); this is only what a break
             * looks like for the instant before the first measurement. */
            height: 24px;
            /* A stretched break is most of a page tall, which made it a huge
             * invisible click target: clicking the empty lower half of a page
             * selected the break and drew an outline round the whole thing,
             * with no way to tell what had been selected. The rest of a page is
             * paper, so clicks belong to the text underneath. Removing it stays
             * possible from the keyboard — Backspace at the top of the next
             * page — which is how a word processor does it anyway. */
            pointer-events: none;
        }
        .cms-editor--paged .cms-page-break__label {
            /* Kept for the selected state only — an always-on "PAGE BREAK"
             * caption is exactly the chrome that made the old canvas read as a
             * web page with dividers rather than as paper. */
            display: none;
        }
        /* Selected (only reachable from the keyboard now): mark the SEAM, not
         * the whole stretched box. An outline round the full height reads as
         * "most of this page is selected", which is what the user saw and
         * could not identify. */
        .cms-editor--paged .cms-editor__mount .ProseMirror .cms-page-break.ProseMirror-selectednode {
            outline: none;
        }
        .cms-editor--paged .cms-page-break.ProseMirror-selectednode .cms-page-break__label {
            display: block;
            top: auto;
            bottom: 6px;
            background: transparent;
            color: var(--cms-selected);
        }
        .cms-editor--paged .cms-page-break.ProseMirror-selectednode {
            outline: 2px solid var(--cms-selected);
            outline-offset: -2px;
        }
 /* Drag-to-reorder handle. Lives in the mount's left padding
         * so it never overlaps prose; the controller toggles display + top as
         * the pointer moves between top-level blocks. */
        .cms-drag-handle {
            position: absolute;
            left: 0;
            width: 16px;
            height: 24px;
            align-items: center;
            justify-content: center;
            color: var(--cms-text-muted);
            cursor: grab;
            border-radius: var(--cms-radius-sm, 4px);
            opacity: .5;
            user-select: none;
            z-index: 3;
            font-size: .9rem;
            transition: opacity .12s, background .12s, color .12s;
        }
        .cms-drag-handle:hover { opacity: 1; background: var(--cms-border-light); color: var(--cms-text); }
        .cms-drag-handle:active { cursor: grabbing; }
        /* The handle at the corner of a table and the line that shows where a hand puts something: over the page, in the
           pixels of the screen, so that neither grows with the zoom. */
        .cms-table-hands { position: absolute; left: 0; top: 0; width: 0; height: 0; z-index: 4; }
        .cms-table-hands__guide { position: absolute; box-sizing: border-box; pointer-events: none; }
        .cms-table-hands__guide[data-way="down"] { border-left: 2px solid var(--cms-accent); margin-left: -1px; }
        .cms-table-hands__guide[data-way="across"] { border-top: 2px solid var(--cms-accent); margin-top: -1px; }
        .cms-table-hands__handle {
            position: absolute; display: flex; align-items: center; justify-content: center; width: 18px; height: 18px; padding: 0;
            border: 1px solid var(--cms-border); border-radius: var(--cms-radius-sm, 4px); background: var(--cms-surface); color: var(--cms-text-muted);
            font-size: 11px; line-height: 1; cursor: pointer; touch-action: none; user-select: none;
        }
        .cms-table-hands__handle:hover { color: var(--cms-text); border-color: var(--cms-accent); }
        .cms-table-hands__handle[data-moves] { cursor: move; }
        .cms-table-hands :is(.cms-table-hands__guide, .cms-table-hands__handle)[hidden] { display: none; }
        /* What the pointer is over at the edges of a table (table-hands): the arrows of Word for a row and a column,
         * drawn here because no browser has them, and the usual ones for a line that can be moved. */
        .cms-editor__mount[data-table-pointer="row"] { cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16'%3E%3Cpath d='M14 1v12l-3-3-2 5-2-1 2-5H5z' stroke='%23fff'/%3E%3C/svg%3E") 14 1, e-resize; }
        .cms-editor__mount[data-table-pointer="column"] { cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16'%3E%3Cpath d='M6.5 1h3v8H13l-5 6-5-6h3.5z' stroke='%23fff'/%3E%3C/svg%3E") 8 15, s-resize; }
        .cms-editor__mount[data-table-pointer="column-line"] { cursor: col-resize; }
        .cms-editor__mount[data-table-pointer="row-line"] { cursor: row-resize; }
        .cms-editor__mount[data-table-pointer="table"] { cursor: move; }
        /* As large as a finger, and drawn no larger. */
        @media (pointer: coarse) { .cms-table-hands__handle::after { content: ""; position: absolute; inset: -12px; } }
        .cms-editor__mount .ProseMirror {
            outline: none;
            min-height: 100%;

            /* The mount is the scroll viewport and carries the vertical padding,
             * but the ProseMirror itself has none — so the FIRST block's top
             * margin (e.g. an h1's .8em) collapses out of the ProseMirror and
             * stacks ON TOP of its min-height:100% box, overflowing the mount by
             * exactly that margin and showing a permanent scrollbar (tall thumb)
             * even for one-line content. Zero the first/last block margins so the
             * fill-height box matches the viewport exactly. */
            > :first-child { margin-top: 0; }
            > :last-child { margin-bottom: 0; }

            /* The gap cursor's own stylesheet, which neither the Tiptap
               extension nor prosemirror-gapcursor injects — the CSS file ships
               beside the package and has to be asked for.
               Without it the caret POSITION works and nothing draws, so the
               author arrows into a place they cannot see and types blind, which
 is barely better than the dead end it fixes.
               Recoloured from the upstream hard-coded black to the text token,
               or it is invisible against the dark theme's paper. */
            .ProseMirror-gapcursor {
                display: none;
                pointer-events: none;
                position: absolute;
            }
            .ProseMirror-gapcursor::after {
                content: "";
                display: block;
                position: absolute;
                top: -2px;
                /*  currentColor, NOT a --cms-* token, and that is the whole of
 the follow-up. I themed this with --cms-text and it
                   was wrong: that is the admin CHROME's text colour, and the
                   paged canvas is PAPER. Measured in dark mode the caret came
                   out rgb(232,237,244) on a sheet that stays rgb(255,255,255) —
                   about 1.05:1, invisible — while the document's own text sat at
                   rgb(17,24,39). currentColor inherits the surface's colour, so
                   the caret is always the colour of the text it is about to
                   insert, on paper and in an inline profile alike. Right by
                   construction rather than by picking the correct token.
                   Wider and thicker than upstream's 20px hairline on purpose:
                   at 1px it reads as a RULE, and it sits two pixels off a
                   table's 1px dashed border, which is exactly the confusion
                   reported. In em so it tracks the document size. */
                width: 2.5em;
                border-top: 2px solid currentColor;
                animation: cms-gapcursor-blink 1.1s steps(2, start) infinite;
            }
            @keyframes cms-gapcursor-blink { to { visibility: hidden; } }
            /* The blink is what makes it read as a caret rather than a stray
               line, so it stays — but motion is a preference, and a static bar
               still says "here". Same call the loader makes. */
            @media (prefers-reduced-motion: reduce) {
                .ProseMirror-gapcursor::after { animation: none; }
            }
            &.ProseMirror-focused .ProseMirror-gapcursor { display: block; }

            p { margin: 0 0 .75em; }
            /* Points, not rem: this is PAPER, and rem is anchored to the admin
             * chrome's root size. A user scaling the UI would otherwise rescale
             * the headings on the canvas while the generated .docx kept its own
             * — the canvas would stop being a preview. These are the same sizes
             * the rem values resolved to (18/15/13.5pt), so nothing shifts, and
             * they now read directly against DocxComposer::HEADING_STYLES.
             *
             *  The line height is STATED, and that is the whole of this note.
             * The admin chrome's own stylesheet carries a rule for h1..h6 with
             * line-height 1.2, and it reached the paper because these rules
             * named every other property and not that one. MEASURED
             * 2026-08-24: an 18pt heading drew on a 21.60pt line where
             * LibreOffice printed it on 22.00, the face's own 1.2207 -- the
             * chrome deciding how tall a line of the DOCUMENT is. The same
             * failure as the rem note above, in a different property.
             * NO BACKTICKS IN HERE: this is a JS template literal.
             *
             * "normal" and not a number: it means the FACE's natural line, so
             * the browser and the engine reach the same answer out of the same
             * font file -- measureBoxAt() reads normal as "no length" and lets
             * the engine use the metric it has already loaded. A number here
             * would be a third opinion about what Carlito is. */
            h1 { font-size: 18pt; font-weight: 700; margin: .8em 0 .4em; line-height: normal; }
            h2 { font-size: 15pt; font-weight: 700; margin: .8em 0 .4em; line-height: normal; }
            h3 { font-size: 13.5pt; font-weight: 600; margin: .8em 0 .4em; line-height: normal; }
            /* All four sides: in an item read from right to left the browser would pad the right one by itself. */
            ul, ol { --cms-list-step: 1.5em; padding: 0 0 0 var(--cms-list-step); margin: 0 0 .75em; }
            /* A list with no item above it: the space after both is the outer one's. */
            :is(ul, ol) > :is(ul, ol) { margin-bottom: 0; }
            /*  These sit on --cms-paper, which is #ffffff in BOTH themes, so
               they take the paper family's inks and not the chrome's. The link
               was --cms-accent: theme-invariant amber, and therefore 2.03 on
               this paper in both themes -- below even the 3:1 for non-text.
               The quote was --cms-text-muted, which DOES vary, drawing ~3.3
               light and ~4.2 dark on the same white. An invariant surface
               needs invariant ink. Now 7.20 and 4.83. */
            blockquote { border-left: 3px solid var(--cms-border); margin: 0 0 .75em; padding-left: 1em; color: var(--cms-paper-muted); }
            a { color: var(--cms-paper-link); text-decoration: underline; }

            /* gridLayout editor visuals. Self-contained so the editor renders
             * correctly regardless of the host theme's Bootstrap state
             * (col-N percentages live here, flex layout is forced with
             * !important so an unrelated theme rule can't collapse columns
             * into a vertical stack). Colour hierarchy follows Word/Docs
             * convention: gray dashed for structural hints, CMS orange for
             * hover/focus indication. None of these styles leak past the
             * .cms-editor__mount scope, so production rendering of the same
             * HTML uses the host theme's grid stylesheet (Bootstrap)
             * untouched. */

            /* Outer wrapper: subtle solid border + faint tint so authors
             * see "this block is a grid" at a glance. */
            .cms-grid {
                padding: 6px;
                margin: .5em 0 .75em;
                border: 1px solid rgba(0, 0, 0, .08);
                border-radius: var(--cms-radius-sm, 4px);
                background: rgba(0, 0, 0, .01);
            }

            /* Row separator: dashed bottom border between stacked rows so
             * multi-row grids show row boundaries. flex !important guards
             * the horizontal layout against any host stylesheet that might
             * unset display on .row. */
            .cms-grid .row {
                display: flex !important;
                flex-wrap: wrap;
                margin: 0;
                padding: 4px 0;
                border-bottom: 1px dashed rgba(0, 0, 0, .12);
            }
            .cms-grid .row:last-child { border-bottom: none; }

            /* Explicit page break — a labelled dashed rule so an
             * author can SEE why the following content will start on a new
             * sheet in the .docx. It is drawn by the node's NodeView, so
             * none of this reaches storage: the stored HTML is a bare
             * <hr data-page-break>, and PageBreakMapper reads the attribute.
             * Word's own convention (dashed rule + caption) on purpose —
             * a solid rule would read as a horizontal rule, which is a
             * DIFFERENT node that prints ink. */
            .cms-page-break {
                position: relative;
                margin: 1em 0;
                border-top: 2px dashed var(--cms-border);
                text-align: center;
                user-select: none;
            }
            /* Pulled up onto the rule and given the canvas colour so it reads
             * as a gap in the line rather than a caption under it. */
            .cms-page-break__label {
                position: relative;
                top: -.75em;
                padding: 0 .5em;
                background: var(--cms-surface);
                font-size: .7rem;
                letter-spacing: .06em;
                text-transform: uppercase;
                color: var(--cms-text-muted);
            }
            /* Atoms are selected whole; without this the only feedback for
             * "this is what Delete will remove" is ProseMirror's default
             * outline, which the dashed border swallows visually. */
            .cms-page-break.ProseMirror-selectednode { border-top-color: var(--cms-selected); }
            .cms-page-break.ProseMirror-selectednode .cms-page-break__label { color: var(--cms-selected); }

            /* A SECTION break, which is a different thing from a page break and
             * has to look like one: a page break starts a new page under the
             * same paper and the same headers, a section break is where those
             * can change. Double rule rather than dashed, so the two are told
             * apart at a glance rather than by reading the caption. */
            .cms-section-break {
                position: relative;
                margin: 1.25em 0;
                border-top: 3px double var(--cms-border);
                text-align: center;
                user-select: none;
            }
            .cms-section-break__label {
                position: relative;
                top: -.75em;
                padding: 0 .5em;
                background: var(--cms-surface);
                font-size: .7rem;
                letter-spacing: .06em;
                text-transform: uppercase;
                color: var(--cms-text-muted);
            }
            .cms-section-break.ProseMirror-selectednode { border-top-color: var(--cms-selected); }
            .cms-section-break.ProseMirror-selectednode .cms-section-break__label { color: var(--cms-selected); }

            /* Callouts (note · warning · tip): tinted box + coloured left rule
             * per kind so the admonition reads as a block while editing —
             * parity with the published theme's .callout styles. */
            .callout {
                margin: .5em 0 .75em;
                padding: .5rem .75rem;
                border-left: 4px solid rgba(0, 0, 0, .2);
                border-radius: var(--cms-radius-sm, 4px);
                background: rgba(0, 0, 0, .03);
            }
            .callout > :first-child { margin-top: 0; }
            .callout > :last-child  { margin-bottom: 0; }
            .callout-note    { border-left-color: #0d6efd; background: rgba(13, 110, 253, .08); }
            .callout-warning { border-left-color: #ffc107; background: rgba(255, 193, 7, .12); }
            .callout-tip     { border-left-color: #198754; background: rgba(25, 135, 84, .10); }
            /* Callout NodeView title line (icon + localized label + the in-place
             * type switcher pushed to the top-right). Decoration only — never
             * serialised (renderHTML emits the bare box). The body wrapper is
             * the NodeView's contentDOM. */
            .callout__title {
                display: flex;
                align-items: center;
                gap: .4rem;
                margin-bottom: .5rem;
                font-weight: 600;
                line-height: 1.2;
                user-select: none;
            }
            .callout__icon-holder { display: inline-flex; flex: 0 0 auto; }
            .callout__icon { width: 1.1em; height: 1.1em; }
            .callout__label { flex: 1 1 auto; }
            .callout__switcher {
                flex: 0 0 auto;
                font-size: .75rem;
                padding: 1px 4px;
                border: 1px solid rgba(0, 0, 0, .15);
                border-radius: var(--cms-radius-sm, 4px);
                background: rgba(255, 255, 255, .7);
                color: inherit;
                cursor: pointer;
            }
            .callout__body > :first-child { margin-top: 0; }
            .callout__body > :last-child  { margin-bottom: 0; }
            .callout-note    .callout__title { color: #0a58ca; }
            .callout-warning .callout__title { color: #997404; }
            .callout-tip     .callout__title { color: #146c43; }

 /* Inline math atom — MathNodeView renders a KaTeX
             * preview into this span (or the raw source as a fallback). A faint
             * tinted chip so the formula reads as an editable atom; the selected
             * state borrows ProseMirror's selectednode class. Display-mode math
             * centres on its own line. KaTeX's own stylesheet (loaded globally)
             * styles the rendered .katex markup inside. */
            .cms-math {
                display: inline-block;
                padding: 0 .15em;
                border-radius: 3px;
                background: rgba(13, 110, 253, .06);
                cursor: pointer;
                vertical-align: baseline;
            }
            .cms-math:hover { background: rgba(13, 110, 253, .12); }
            .cms-math.ProseMirror-selectednode {
                background: var(--cms-selected-light);
                outline: 1px solid var(--cms-selected);
            }
            .cms-math--display { display: block; text-align: center; margin: .5em 0; }
            .cms-math--empty, .cms-math--error {
                font-family: var(--cms-font-mono, monospace);
                font-size: .85em;
                color: #b07014;
            }
            .cms-math--error { background: rgba(220, 53, 69, .1); }

            /* Self-contained col-N geometry — independent of Bootstrap. */
            .row > [class*="col-"] { padding: 8px 12px; box-sizing: border-box; }
            .col-1  { flex: 0 0 8.3333%;  max-width: 8.3333%; }
            .col-2  { flex: 0 0 16.6666%; max-width: 16.6666%; }
            .col-3  { flex: 0 0 25%;      max-width: 25%; }
            .col-4  { flex: 0 0 33.3333%; max-width: 33.3333%; }
            .col-5  { flex: 0 0 41.6666%; max-width: 41.6666%; }
            .col-6  { flex: 0 0 50%;      max-width: 50%; }
            .col-7  { flex: 0 0 58.3333%; max-width: 58.3333%; }
            .col-8  { flex: 0 0 66.6666%; max-width: 66.6666%; }
            .col-9  { flex: 0 0 75%;      max-width: 75%; }
            .col-10 { flex: 0 0 83.3333%; max-width: 83.3333%; }
            .col-11 { flex: 0 0 91.6666%; max-width: 91.6666%; }
            .col-12 { flex: 0 0 100%;     max-width: 100%; }

            /* Column wrapper. min-height keeps empty cells visible. */
            .cms-grid-column {
                position: relative;
                min-height: 48px;
                transition: background .15s;
            }
            /* Default boundary: gray dashed (structural hint, no urgency).
             * pointer-events: none lets clicks fall through to ProseMirror. */
            .cms-grid-column::before {
                content: '';
                position: absolute;
                inset: 0;
                border: 1px dashed rgba(0, 0, 0, .22);
                background: rgba(0, 0, 0, .015);
                border-radius: 2px;
                pointer-events: none;
                transition: border-color .15s, background .15s;
            }
            /* Hover: orange tint, signals the column the resize handle will
             * act on if the cursor moves to the right edge. */
            .cms-grid-column:hover::before {
                border-color: color-mix(in srgb, var(--cms-accent) 55%, transparent);
                background: color-mix(in srgb, var(--cms-accent) 4%, transparent);
            }
            /* Focus inside the column (typing in a child block): a stronger
             * orange so the "active" column is unambiguous in multi-column
             * layouts. */
            .cms-grid-column:focus-within::before {
                border-color: color-mix(in srgb, var(--cms-accent) 70%, transparent);
                background: color-mix(in srgb, var(--cms-accent) 6%, transparent);
            }
            .cms-grid-column__content { min-height: 24px; }
            /* Resize handle: invisible by default, lights up on hover of
             * the column wrapper, fully filled while dragging. z-index above
             * the ::before pseudo-border so the colour is visible. */
            .cms-grid-column__handle {
                position: absolute;
                top: 0;
                right: -4px;
                width: 8px;
                height: 100%;
                cursor: col-resize;
                background: transparent;
                z-index: 2;
                user-select: none;
            }
            .cms-grid-column:hover > .cms-grid-column__handle {
                background: color-mix(in srgb, var(--cms-accent) 25%, transparent);
            }
            .cms-grid-column__handle--dragging,
            .cms-grid-column__handle--dragging:hover {
                background: color-mix(in srgb, var(--cms-accent) 55%, transparent);
            }
            /* Live drag preview — overrides Bootstrap's col-N width while
             * the user is dragging. Removed automatically on mouseup. */
            .cms-grid-column[data-cms-grid-preview="1"]  { flex: 0 0 8.3333%;  max-width: 8.3333%; }
            .cms-grid-column[data-cms-grid-preview="2"]  { flex: 0 0 16.6666%; max-width: 16.6666%; }
            .cms-grid-column[data-cms-grid-preview="3"]  { flex: 0 0 25%;      max-width: 25%; }
            .cms-grid-column[data-cms-grid-preview="4"]  { flex: 0 0 33.3333%; max-width: 33.3333%; }
            .cms-grid-column[data-cms-grid-preview="5"]  { flex: 0 0 41.6666%; max-width: 41.6666%; }
            .cms-grid-column[data-cms-grid-preview="6"]  { flex: 0 0 50%;      max-width: 50%; }
            .cms-grid-column[data-cms-grid-preview="7"]  { flex: 0 0 58.3333%; max-width: 58.3333%; }
            .cms-grid-column[data-cms-grid-preview="8"]  { flex: 0 0 66.6666%; max-width: 66.6666%; }
            .cms-grid-column[data-cms-grid-preview="9"]  { flex: 0 0 75%;      max-width: 75%; }
            .cms-grid-column[data-cms-grid-preview="10"] { flex: 0 0 83.3333%; max-width: 83.3333%; }
            .cms-grid-column[data-cms-grid-preview="11"] { flex: 0 0 91.6666%; max-width: 91.6666%; }
            .cms-grid-column[data-cms-grid-preview="12"] { flex: 0 0 100%;     max-width: 100%; }

            /* formField chip — inline atom node rendered by FormFieldNodeView.
             * Distinct visual treatment from prose so authors can spot fields
             * at a glance; click on the chip dispatches the edit action via
             * the cms-form-field-edit custom event. */
            .cms-form-field {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                padding: 1px 6px;
                margin: 0 1px;
                background: color-mix(in srgb, var(--cms-accent) 15%, transparent);
                border: 1px dashed color-mix(in srgb, var(--cms-accent) 50%, transparent);
                border-radius: var(--cms-radius-sm, 4px);
                cursor: pointer;
                user-select: none;
                font-size: .9em;
                line-height: 1.4;
                white-space: nowrap;
                vertical-align: baseline;
            }
            .cms-form-field:hover { background: color-mix(in srgb, var(--cms-accent) 25%, transparent); }
            .cms-form-field--selected,
            .cms-form-field.ProseMirror-selectednode {
                background: var(--cms-selected-light);
                border-style: solid;
            }
            .cms-form-field__icon { font-size: .9em; color: #b07014; }
            .cms-form-field__label { font-weight: 500; color: #1f2937; }
            .cms-form-field__type-hint {
                font-size: .8em;
                opacity: .7;
                font-style: italic;
                color: var(--cms-text-secondary);
            }
            .cms-form-field__required { color: var(--cms-danger); font-weight: 700; margin-left: 2px; }

            /* Tiptap @tiptap/extension-table editor styles. Mirror the
             * gridLayout colour hierarchy: gray dashed cell borders by
             * default, orange tint on hover, full orange highlight on
             * Tiptap's selectedCell class.
             * The package ships behaviour only — without these rules
             * tables render border-less in the editor. Production
             * rendering uses whatever the theme provides.
             *
             *  These reach the REPEATED header too, and have to: it is a row
             * of this same table, drawn again by a widget decoration. That is
             * the whole reason it is drawn there rather than beside the page. */
            table {
                border-collapse: collapse;
                margin: .5em 0 .75em;
                table-layout: fixed;
                width: 100%;
                overflow: hidden;
            }
            table td, table th {
                border: 1px dashed rgba(0, 0, 0, .22);
                box-sizing: border-box;
                min-width: 60px;
                min-height: 32px;
                padding: 6px 10px;
                position: relative;
                vertical-align: top;
                word-break: break-word;
                transition: background .15s;
            }
            table th {
                background: rgba(0, 0, 0, .04);
                font-weight: 600;
                text-align: left;
            }
            /*  A repeated header is a copy, not a place to work: no caret, no
             * selection, and no hover telling the author a cell is live. */
            tr.cms-repeat-header, tr.cms-repeat-header > * {
                pointer-events: none;
                user-select: none;
            }
            /* Hover signals the cell the cursor will land in; matches the
             * gridLayout column hover for a consistent "active region" cue. */
            table td:hover, table th:hover { background: color-mix(in srgb, var(--cms-accent) 4%, transparent); }
            /* Tiptap stamps the selectedCell class on cells the user has
             * selected (single click, click-and-drag, full-row / full-column
             * shortcuts). The ::after overlay is the canonical pattern from
             * Tiptap's own examples — sits above the cell content but below
             * the resize handle. */
            /* The browser holds the text of one of these cells selected, and
             * would draw it in the colours of selected text beside the others. */
            table .selectedCell::selection, table .selectedCell *::selection { background: transparent; color: currentColor; }
            table .selectedCell::after {
                content: '';
                position: absolute;
                inset: 0;
                background: var(--cms-selected);
                opacity: .15;
                pointer-events: none;
                z-index: 2;
            }

            /* A document's picture: framed while selected, with a corner to
             * pull on either side where the document can be changed. */
            /* Its foot on the baseline, as Word stands it, and the line keeps the room under the letters. The containment says so
               for whatever is in it: a host's style sheet may centre every image, and the letters stood at its middle. */
            .cms-picture { vertical-align: baseline; line-height: 0; contain: layout; }
            .cms-picture.ProseMirror-selectednode .cms-picture__frame { outline: 2px solid var(--cms-accent); outline-offset: 1px; }
            .cms-picture__out-of-reach { display: inline-block; box-sizing: border-box; padding: 6px; overflow: hidden; border: 1px dashed var(--cms-border); color: var(--cms-text-muted); font-size: 12px; line-height: 1.3; }
            .cms-picture__corner { display: none; position: absolute; bottom: -6px; width: 12px; height: 12px; box-sizing: border-box; border: 2px solid var(--cms-accent); background: var(--cms-surface); }
            .cms-picture__corner--bottom-left { left: -6px; cursor: nesw-resize; }
            .cms-picture__corner--bottom-right { right: -6px; cursor: nwse-resize; }
            &[contenteditable="true"] .cms-picture.ProseMirror-selectednode .cms-picture__corner,
            .cms-picture--resizing .cms-picture__corner { display: block; }

 /* -- Editor code block (lowlight) + code tabs.
             * A dark "code box" with the atom-one-dark token palette so authors
             * see coloured syntax while editing. The highlight spans come from
             * CodeBlockLowlight's view-layer decorations — getHTML() still emits
             * clean <pre><code class="language-x">source</code></pre> (no hljs
             * spans), so stored content stays inside the sanitiser allow-list.
             * The same palette is mirrored in theme-default's app.scss. */
            .cms-code-block { position: relative; margin: .5em 0 .75em; }
            .cms-code-block__lang {
                position: absolute;
                top: 6px;
                right: 6px;
                z-index: 2;
                font-size: .72rem;
                line-height: 1.4;
                padding: 1px 4px;
                color: #abb2bf;
                background: rgba(255, 255, 255, .08);
                border: 1px solid rgba(255, 255, 255, .18);
                border-radius: var(--cms-radius-sm, 4px);
                cursor: pointer;
            }
            .cms-code-block__lang:hover { background: rgba(255, 255, 255, .16); }

            pre {
                background: #282c34;
                color: #abb2bf;
                padding: 12px 14px;
                border-radius: var(--cms-radius, 6px);
                overflow-x: auto;
                font-family: var(--cms-font-mono, monospace);
                font-size: .85rem;
                line-height: 1.5;
                white-space: pre;
            }
            pre code {
                background: none;
                color: inherit;
                padding: 0;
                font-size: inherit;
                font-family: inherit;
            }
            /* atom-one-dark token palette (shared verbatim with theme-default). */
            pre code .hljs-comment, pre code .hljs-quote { color: #5c6370; font-style: italic; }
            pre code .hljs-doctag, pre code .hljs-keyword, pre code .hljs-formula { color: #c678dd; }
            pre code .hljs-section, pre code .hljs-name, pre code .hljs-selector-tag,
            pre code .hljs-deletion, pre code .hljs-subst { color: #e06c75; }
            pre code .hljs-literal { color: #56b6c2; }
            pre code .hljs-string, pre code .hljs-regexp, pre code .hljs-addition,
            pre code .hljs-attribute, pre code .hljs-meta .hljs-string { color: #98c379; }
            pre code .hljs-attr, pre code .hljs-variable, pre code .hljs-template-variable,
            pre code .hljs-type, pre code .hljs-selector-class, pre code .hljs-selector-attr,
            pre code .hljs-selector-pseudo, pre code .hljs-number { color: #d19a66; }
            pre code .hljs-symbol, pre code .hljs-bullet, pre code .hljs-link,
            pre code .hljs-meta, pre code .hljs-selector-id, pre code .hljs-title { color: #61aeee; }
            pre code .hljs-built_in, pre code .hljs-title.class_,
            pre code .hljs-class .hljs-title { color: #e6c07b; }
            pre code .hljs-emphasis { font-style: italic; }
            pre code .hljs-strong { font-weight: 700; }
            pre code .hljs-link { text-decoration: underline; }

            /* code tabs: a tab strip above the stacked code panels. */
            .cms-code-tabs { margin: .5em 0 .75em; border-radius: var(--cms-radius, 6px); overflow: hidden; }
            .cms-code-tabs__bar {
                display: flex;
                flex-wrap: wrap;
                gap: 2px;
                padding: 4px 4px 0;
                background: #21252b;
            }
            .cms-code-tabs__tab {
                font-size: .75rem;
                padding: 4px 10px;
                color: #abb2bf;
                background: transparent;
                border: none;
                border-top-left-radius: var(--cms-radius-sm, 4px);
                border-top-right-radius: var(--cms-radius-sm, 4px);
                cursor: pointer;
            }
            .cms-code-tabs__tab:hover { background: rgba(255, 255, 255, .06); }
            .cms-code-tabs__tab--active { background: #282c34; color: var(--cms-text-inverse); }
            .cms-code-tabs__panels .cms-code-block { margin: 0; }
            .cms-code-tabs__panels pre { margin: 0; border-radius: 0; }
        }
    `],
})
export class CoolmsEditorComponent implements AfterViewInit, OnDestroy {
    readonly profile        = input.required<string>();
    readonly content        = model<string>('');
    readonly contentAdapter = input<ContentAdapter | null>(null);
    /**
     * Opaque string the host bumps to force a clean re-mount of Tiptap with
     * the current `content`. Use case: page-editor's locale tabs -- switching
     * BE -> EN swaps the storage payload, and we want a fresh Tiptap instance
     * so cursor / undo history don't leak across documents.
     */
    readonly mountKey = input<string>('');

    /**
     * Paper dimensions (CSS lengths) that turn the canvas into SHEETS -- the
     * "Word look". Null keeps the plain flowing canvas every other
     * surface uses; a web page has no pages, and drawing one there would be a
     * lie about the output.
     *
     * ## What the sheets do and do not claim
     *
     * The width and margins are exact, and every EXPLICIT page break starts a
     * new sheet -- so what you see matches the .docx wherever the author decided
     * the pages. Content that overflows a sheet is NOT re-flowed onto the next
     * one: that needs Word's line-breaking and font metrics, and a browser's
     * answer would be a confident second opinion that disagrees with the file.
     * The sheet keeps growing instead, which reads as "this page is too long"
     * rather than as a wrong page count.
     */
    readonly pageGeometry = input<PageGeometry | null>(null);

    /**
     * Load the units a stored DOCUMENT needs and page content does not.
     *
     * ## Why this is a switch and not simply always on
     *
     * ProseMirror strips what it cannot model, so a document carrying an
     * underline, a picture or a footnote reference loses it the moment an
     * editor without those units opens the file. That argues for always on --
     * and the page path argues the other way: `HtmlProfileSanitizer` removes
     * `<u>` and `<img>` from page content on save, so an editor that kept them
     * would show an author something the server then silently discards. Two
     * surfaces disagreeing about what survives is worse than either rule.
     *
     * Documents do not pass through that sanitizer, which is exactly where
     * these belong and where they are switched on.
     */
    readonly preserveDocumentFormatting = input<boolean>(false);

    /**
     * Whether a text this editor cannot give back whole is opened for reading only, with a line that says what would go.
     * By itself so for a stored template, which is a text with a translation (`contentAdapter`): it is written over its
     * file. A message or a comment is not held back.
     */
    readonly holdsBackLosses = input<boolean | null>(null);

    /**
     * The one unit whose rules turn what is typed into formatting, in place of the rules of every other unit: a message's
     * field, where one asterisk is bold and a list begins on any line. Read as the editor opens; null leaves each unit its own.
     */
    readonly typingRules = input<Extension | null>(null);

    /** What the text would lose by a save from here, as it was taken in last; null when that could not be found out. */
    private readonly lost = signal<readonly string[] | null>([]);

    /** Why the text is held back: what would go, the first few by name. Null while nothing is held back, and in the source, which keeps all. */
    protected readonly heldBack = computed<string | null>(() => {
        const lost = this.lost();
        if (lost?.length === 0 || this.sourceMode()) return null;
        if (lost === null) return 'What a save would keep of this text could not be found out, so it is open for reading only.';
        const more = lost.length - LOSSES_SAID;

        return `This editor cannot keep everything in this text, so it is open for reading only. It would lose ${more > 0 ? `${lost.slice(0, LOSSES_SAID).join(', ')} and ${more} more` : lost.join(', ')}.`;
    });

    /** Read only: the host says so, or a save would lose a part of the text. */
    protected readonly fixed = computed<boolean>(() => this.readOnly() || this.heldBack() !== null);

    /** Whether the source can be edited where the page cannot: the profile has the button for it, and the host lets write. */
    protected readonly offersSource = computed<boolean>(() => !this.readOnly()
        && (this.profileSlice()?.contributors ?? []).some((node) => node.actionType === 'editor.toggleSourceMode'));
    /**
     * A kept fragment's Remove was pressed: the host asks the person, and on yes calls `removeKeptFragment(id)`.
     * Nothing is removed until then.
     */
    readonly keptRemoveRequested = output<KeptRemoveRequest>();
    /**
     * How many pictures of a paste or a drop did not come in: a document holds a picture itself and not the address of
     * one, and some kinds cannot be read here. The host says it to the person.
     */
    readonly picturesLeftOut = output<number>();

    /**
     * Show the content without letting it change: for a person who may read it and not write it. The toolbar is
     * hidden and nothing typed, pasted or dropped reaches the content. Switching it does not re-mount.
     */
    readonly readOnly = input<boolean>(false);

    /**
     * Where the person left this text. The desk goes there as soon as the pages are laid out, and stays there through every
     * layout after it, until the person first presses, types or scrolls. One that comes after that is not used.
     */
    readonly openAt = input<PlaceInText | null>(null);
    /** Where the desk stands, told from the person's first move on: on every scroll, zoom and layout. No change of the text. */
    readonly placeChange = output<PlaceInText>();

    @ViewChild('editorMount') private editorMountRef?: ElementRef<HTMLElement>;

    private readonly host         = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly source       = inject(EDITOR_MANIFEST_PROVIDER);
    private readonly actions      = inject(EditorActionRegistry);
    private readonly extensions   = inject(EditorExtensionRegistry);

    /** The vendored faces the engine measures. Null until they arrive. */
    private documentFonts: FontCatalogue | null = null;
    private fontsRequested = false;
    private engineRequested = false;

    /**
     * Every family the catalogue has been asked for.
     *
     *  A document names its own faces per RUN, and the engine holds only
     * what it was told to fetch -- an unheld family resolves to the base one,
     * which is a silent change to the page count. So the families are collected
     * from the document and requested before the layout can be wrong about
     * them.
     */
    private readonly requestedFamilies = new Set<string>([DOCUMENT_FONT_FAMILY]);

    /**
     * Where each page begins, as document positions, straight from the engine.
     *
     * Position 0 is page one. Everything after it is a boundary the engine
     * FOUND -- including the ones no author placed, which is what makes the
     * counter describe the document rather than the breaks in it.
     */
    private readonly pageStarts = signal<readonly number[]>([0]);

    /** Sheet height plus the workspace gap -- the distance from page to page. */
    private pagePitchPx = 0;
    private pageHeightPx = 0;
    private readonly injector     = inject(Injector);
    private readonly translate    = inject(EDITOR_TRANSLATE, { optional: true });

    /** Toggles the textarea source view. */
    readonly sourceMode = signal(false);
    /** Bumps when Tiptap fires `update`/`selectionUpdate` so isActive recomputes. */
    private readonly stateTick = signal(0);
    /** Live Tiptap instance; null while torn down. */
    private tiptap: Editor | undefined;

    protected readonly tableMenu = TableBubbleMenuComponent;
    protected readonly pictureTools = PictureToolsComponent;
    private readonly pictureInjectors = new WeakMap<Editor, Injector>();

    /** The picture tools' injector while a picture of an editable document is selected, else null: the row is drawn exactly then. */
    protected pictureRow(): Injector | null {
        this.stateTick();
        return this.rowsShown.picture = this.pressing ? this.rowsShown.picture : this.pictureToolsNow();
    }

    private pictureToolsNow(): Injector | null {
        const editor = this.tiptap;
        if (!editor || this.readOnly() || this.sourceMode() || !editor.isEditable || !this.preserveDocumentFormatting()) return null;
        if (selectedPicture(editor) === null) return null;
        let made = this.pictureInjectors.get(editor);
        if (!made) {
            made = Injector.create({ providers: [{ provide: PICTURE_TOOLS_DATA, useValue: { editor } }], parent: this.injector });
            this.pictureInjectors.set(editor, made);
        }
        return made;
    }

    /** The table tools' injector per editor, made once: the row is handed the editor it acts on. */
    private readonly tableInjectors = new WeakMap<Editor, Injector>();

    /**
     * The table tools' injector while the caret is in a table of an editable editor whose profile has table controls,
     * else null: the row is drawn exactly then. Read on every selection change, as the font controls are.
     */
    protected tableRow(): Injector | null {
        this.stateTick();
        return this.rowsShown.table = this.pressing ? this.rowsShown.table : this.tableToolsNow();
    }

    /**
     * The rows of tools as last shown. While a button is held down on the page they stay as they are: a row that comes with
     * the press moves the page under the hand, and a drag over cells began in another row than the one pressed.
     */
    private readonly rowsShown: { table: Injector | null; picture: Injector | null } = { table: null, picture: null };
    private pressing = false;

    private tableToolsNow(): Injector | null {
        const editor = this.tiptap;
        if (!editor || this.readOnly() || this.sourceMode() || !editor.isEditable) return null;
        if (!editor.extensionManager.extensions.some(e => e.name === 'tableControls')) return null;
        const { $from } = editor.state.selection;
        for (let depth = $from.depth; depth > 0; depth--) {
            if ($from.node(depth).type.name === 'table') {
                let made = this.tableInjectors.get(editor);
                if (!made) {
                    made = Injector.create({
                        providers: [{ provide: TABLE_BUBBLE_MENU_DATA, useValue: { editor } }],
                        parent: this.injector,
                    });
                    this.tableInjectors.set(editor, made);
                }
                return made;
            }
        }
        return null;
    }

    /** Listener bound on mount so we can detach on unmount / re-mount. */
    private formFieldEditListener: ((event: Event) => void) | undefined;
    private keptRemoveListener: ((event: Event) => void) | undefined;

    /** Removes a kept fragment, after the host asked the person: the one way one leaves the document. */
    removeKeptFragment(id: string): boolean {
        return this.tiptap?.commands.removeKeptFragment(id) ?? false;
    }

    /**
     * Resolved profile slice for the active `profile` input. Returns null
     * when the manifest doesn't carry the named profile (e.g. anonymous
     * boot pre-login, or a typo). Treated as "no toolbar / no widgets" by
     * downstream computeds so the editor still mounts a usable surface.
     */
    private readonly profileSlice = computed<EditorProfileManifest | null>(() =>
        this.source.getProfile(this.profile()),
    );

    /** The editor's own width, as last measured; 0 before the first. */
    private readonly width = signal(0);

    /** Drawn narrow, as on a phone: its tools are a finger's size. */
    readonly narrow = computed<boolean>(() => this.width() > 0 && this.width() < NARROW_PX);

    /** What the editor's owner puts on the tabs. */
    private readonly ownersTools = contentChildren(CmsEditorToolDirective);

    /** Whether the tools stand on tabs: over a document, and wherever the owner puts a tool of its own on one. */
    protected readonly tabbed = computed<boolean>(() => this.paged() || this.ownersTools().length > 0);

    /** The tabs over a document, each with its tools; one that has none is left out. */
    protected readonly tabs = computed(() =>
        documentTabs(this.profileSlice()?.contributors ?? [], { own: this.offersFonts(), styles: this.paragraphStyles().length > 0 })
            .map((tab) => ({ ...tab, owners: this.ownersTools().filter((tool) => tool.tab() === tab.name) }))
            .filter((tab) => tab.entries.length > 0 || tab.owners.length > 0));

    /** The tab a person chose last, and whether the tools under the tabs are hidden. */
    protected readonly tab = signal<string | null>(null);
    protected readonly toolsHidden = signal(false);

    /** The profile's buttons of an editor without tabs, in one order; the row draws as many as it has room for. */
    readonly toolbar = computed<ReadonlyArray<ToolbarEntry>>(() => toolbarEntries({
        nodes: this.profileSlice()?.contributors ?? [],
        width: this.width(),
    }));

    private readonly floating = inject(FloatingMenus);

    /** Whether there is a step to take back, or one to take again. */
    protected canStep(way: 'undo' | 'redo'): boolean {
        this.stateTick();

        return this.tiptap?.can()[way]() ?? false;
    }

    protected step(way: 'undo' | 'redo'): void {
        this.tiptap?.chain().focus()[way]().run();
        this.stateTick.update((t: number) => t + 1);
    }

    /** Active profile's storage allow-list. Empty array when unknown. */
    private readonly allowedWidgets = computed<ReadonlyArray<string>>(() =>
        this.profileSlice()?.allowedWidgets ?? [],
    );

    /** Tracks whether the first mount has happened so re-mount triggers
     *  fire only after the view is stable. Without this, the effect below
     *  would race with ngAfterViewInit and double-mount on first paint. */
    private mounted = false;

    /**
     * Empty/non-empty flip of the bound content. The mount effect tracks
     * this (not the full content body) so the editor remounts when content
     * arrives async after an empty initial mount, but stays put across
     * keystrokes (which keep emptiness=false consistently).
     */
    private readonly contentEmptiness = computed(() => this.content().trim() === '');

    /**
     * The last value this editor pushed OUT through `content`.
     *
     * Lets the mount effect tell content arriving from the host apart from
     * content the author just typed -- see the effect for why that matters.
     */
    private selfEmitted: string | null = null;

    /** What the mount effect saw last time, so it knows WHICH input moved. */
    private lastMountTriggers: {
        profile: unknown;
        nodes: unknown;
        key: unknown;
        empty: boolean;
    } | null = null;

    constructor() {
        // The font list, asked for when the editor first offers fonts -- not
        // at mount. A host may hand over its paper after the first render
        // (the dtmpl dialog reads it from the server), and this follows it.
        effect(() => {
            if (this.offersFonts() && !this.familiesRequested) {
                this.familiesRequested = true;
                untracked(() => this.requestOfferedFamilies());
            }
        });

        // Two fingers on the sheet are the editor's; the source view has none. The scroller comes and goes with that view.
        effect((onCleanup) => {
            const scroller = this.scroller()?.nativeElement;
            if (!scroller || !this.paged()) return;
            onCleanup(followPagePinch(scroller, {
                page: () => this.pinchedPage(),
                draw: (drawn) => this.drawPinch(drawn),
                came: (came) => this.pinchCame(came),
            }));
        });

        // Read only follows the input on the mounted editor; no update is emitted, so the content is not rewritten.
        // Turning it on in the source view goes back to the visual one: with the toolbar hidden, nothing else could.
        effect(() => {
            const readOnly = this.readOnly();
            untracked(() => {
                if (readOnly && this.sourceMode()) {
                    this.toggleSourceMode();
                    return;
                }
                this.tiptap?.setEditable(!this.fixed(), false);
            });
        });

        // The numbers of notes follow the input on the mounted editor; a wider number can move a line.
        effect(() => {
            const numbering = this.noteNumbering();
            untracked(() => {
                const editor = this.tiptap;
                if (undefined === editor || editor.isDestroyed || undefined === noteNumbersKey.getState(editor.state)) return;
                editor.view.dispatch(renumbered(editor.state.tr, numbering));
                this.schedulePaginate();
            });
        });

        // Re-mount whenever profile, manifest contributors, the host-supplied
        // mountKey, or the content's empty-vs-non-empty state change. We
        // deliberately don't track the content body itself so keystrokes
        // don't tear down the editor.
        effect(() => {
            const triggers = {
                profile: this.profile(),
                nodes: this.profileSlice()?.contributors,
                key: this.mountKey(),
                empty: this.contentEmptiness(),
            };
            const previous = this.lastMountTriggers;
            this.lastMountTriggers = triggers;
            if (!this.mounted || null === previous) {
                return;
            }

            //  An emptiness flip the AUTHOR caused is not content arriving.
            //
 // This was that defect, reported as "I press Enter and the cursor
            // disappears, then comes back at the first position -- it looks like
            // a reset". It was: typing the first character into an EMPTY
            // document takes `content` from '' to '<p></p>', which flips
            // `contentEmptiness` and remounts Tiptap underneath the keystroke.
            // A fresh editor has a fresh selection, so the caret goes to the
            // start of the document and the focus goes nowhere.
            //
            // The flip this effect is FOR -- a host that mounts the editor empty
            // and fetches the content afterwards -- looks identical from
            // emptiness alone. What separates them is authorship, so that is
            // what is tested: content the editor itself just emitted is content
            // it already holds, and re-installing it can only lose the caret.
            // Read untracked, or the effect would depend on every keystroke.
            const onlyEmptinessMoved = previous.profile === triggers.profile
                && previous.nodes === triggers.nodes
                && previous.key === triggers.key;
            if (onlyEmptinessMoved && untracked(() => this.content()) === this.selfEmitted) {
                return;
            }

            // Defer past the current change-detection cycle so the
            // ViewChild ref is fresh when we read it again.
            setTimeout(() => void this.mount(), 0);
        });

        // Paper dimensions ride on the HOST as custom properties, set
        // imperatively rather than bound. The host element always exists -- the
        // mount comes and goes with source mode -- and custom properties
        // inherit, so one write reaches every sheet rule below. Clearing them
        // when the geometry goes away matters: a stale --cms-page-width on a
        // non-paged editor would size nothing today and something wrong later.
        effect(() => {
            const style = this.host.nativeElement.style;
            const geometry = this.pageGeometry();
            if (geometry) {
                style.setProperty('--cms-page-width', geometry.width);
                style.setProperty('--cms-page-height', geometry.height);
                // Written in the SAME breath as the paper, and defaulted here
                // rather than in a CSS fallback, so the four sides can never be
                // undefined while the paged class is on the host.
                const margins = pageMarginsOf(geometry);
                for (const [side, property] of Object.entries(PAGE_MARGIN_PROPERTIES)) {
                    style.setProperty(property, margins[side as keyof PageMargins]);
                }
            } else {
                style.removeProperty('--cms-page-width');
                style.removeProperty('--cms-page-height');
                style.removeProperty('--cms-page-zoom');
                style.removeProperty('--cms-paper-height');
                for (const property of Object.values(PAGE_MARGIN_PROPERTIES)) {
                    style.removeProperty(property);
                }
            }
            // Laid out again for other paper and for other tab stops of the file, never for a zoom.
            this.paragraphStyles();
            this.defaultTabStop();
            untracked(() => this.layOut());
        });

        // A listener of its own: one in the template would check the whole editor at every step of a scroll.
        effect((onCleanup) => {
            const scroller = this.scroller()?.nativeElement;
            if (undefined === scroller) return;
            const follow = (): void => { this.followScroll(); this.tellPlace(); };
            scroller.addEventListener('scroll', follow, { passive: true });
            // A desk that is new, as after the source, stands at its beginning, whatever page the old one stood at.
            untracked(() => { this.turnedTo = null; this.followScroll(); });
            onCleanup(() => scroller.removeEventListener('scroll', follow));
        });

        effect((onCleanup) => {
            const host = this.host.nativeElement;
            // Under the notice of a page still being laid out there is nothing to move.
            const moved = (): void => { this.moved ||= this.canvasReady(); };
            for (const kind of MOVES) host.addEventListener(kind, moved, { capture: true, passive: true });
            onCleanup(() => { for (const kind of MOVES) host.removeEventListener(kind, moved, true); });
        });
        effect(() => {
            this.openAt();
            untracked(() => this.standAtPlace());
        });

        // A press on the page holds the rows of tools as they are, and a row that comes or goes above the page leaves the
        // page where it stands on the screen: the pane scrolls by as much as it was moved, in the same frame. Only while the
        // person is in the page: a file whose first thing is a table opens at its beginning.
        effect((onCleanup) => {
            const scroller = this.scroller()?.nativeElement;
            if (undefined === scroller) return;
            const press = (): void => { this.pressing = true; };
            const release = (): void => {
                if (!this.pressing) return;
                this.pressing = false;
                this.stateTick.update((t: number) => t + 1);
            };
            const rowsAbove = (): number => [...scroller.closest('.cms-editor')?.querySelectorAll<HTMLElement>('.cms-editor__table-row, .cms-toolbar-tabs__tools') ?? []].reduce((sum, row) => sum + row.offsetHeight, 0);
            let above = rowsAbove();
            // At the beginning of a document there is nothing to scroll back by: what was short is taken off when the
            // rows return, unless the person has scrolled meanwhile, and the page stands where it stood.
            let short = 0, left = 0;
            const moved = new ResizeObserver(() => {
                const by = rowsAbove() - above;
                if (by === 0) return;
                above += by;
                const held = scroller.scrollTop > 0 || scroller.contains(document.activeElement);
                const to = held ? scroller.scrollTop + by + (scroller.scrollTop === left ? short : 0) : scroller.scrollTop;
                if (held) scroller.scrollTop = to;
                left = scroller.scrollTop;
                short = Math.min(0, to);
            });
            moved.observe(scroller);
            scroller.addEventListener('pointerdown', press, true);
            for (const end of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(end, release);
            onCleanup(() => {
                moved.disconnect();
                scroller.removeEventListener('pointerdown', press, true);
                for (const end of ['pointerup', 'pointercancel', 'blur']) window.removeEventListener(end, release);
                this.pressing = false;
            });
        });
    }

    ngAfterViewInit(): void {
        this.mounted = true;
        void this.mount();

        // The pane changes width for reasons this component never hears about
        // -- the split preview opening, fullscreen, the browser window.
        // Observing the HOST rather than the mount covers all of them with one
        // subscription that survives source mode: the mount element is inside
        // an @if and is replaced every time it toggles, so an observer bound to
        // it would end up watching a detached node.
        // WIDTH only: the fit depends on nothing else, and a host that grows with its content changes height whenever a
        // layout or a float correction redraws -- answering that with another fit and another layout is the loop the
        // autozoom once ran.
        // The room beside the side panel counts as the host's own width does: the panel opens inside the host.
        const page = this.host.nativeElement.querySelector<HTMLElement>('.cms-side-panel__page');
        let room = page?.clientWidth ?? 0;
        this.fitObserver = new ResizeObserver(() => {
            const width = this.host.nativeElement.clientWidth;
            const left = page?.clientWidth ?? 0;
            if (width === this.width() && left === room) return;
            room = left;
            this.width.set(width);
            this.fitSheet();
        });
        this.fitObserver.observe(this.host.nativeElement);
        if (null !== page) this.fitObserver.observe(page);
        this.width.set(this.host.nativeElement.clientWidth);
        this.layOut();
    }

    ngOnDestroy(): void {
        this.fitObserver?.disconnect();
        // Before the editor goes: a frame booked by the last keystroke would
        // otherwise fire against a destroyed view and throw where nobody is
        // looking.
        if (0 !== this.paginateFrame) {
            cancelAnimationFrame(this.paginateFrame);
            this.paginateFrame = 0;
        }
        this.round++;
        this.tiptap?.destroy();
    }

    /** True when the host handed us paper -- the "Word look" canvas. */
    readonly paged = computed<boolean>(() => null !== this.pageGeometry());

    /**
     * Does this editor offer fonts? The ONE place it is decided: the toolbar's
     * font slot and the request for the list it fills are both read from here,
     * so they cannot drift apart.
     *
     * The list is the API's font registry, behind the API's authorization. A
     * mount that offers no font -- every inline, comment and page profile --
     * never asks for it: a caller the registry refuses would collect a 403 on
     * every page load for a select they are never shown.
     */
    readonly offersFonts = computed<boolean>(() => this.paged() && !this.sourceMode());

    /** Set the first time {@link offersFonts} holds; the list is asked for once. */
    private familiesRequested = false;

    /** The sheet's width at 100%, as last measured. */
    private paperPx = 0;

    /** Watches the workspace so the sheet re-fits when the pane resizes. */
    private fitObserver?: ResizeObserver;

    /** The frame a repagination is already booked for; 0 when none is. */
    private paginateFrame = 0;

    /**
     * Scale the sheet down until it fits the pane, the way Word's zoom-to-fit
     * does -- and never up.
     *
     * A4 landscape is 1123px of paper; the dialog gives about 950. Without
     * this the page is simply cut off on the right, which is the one thing a
     * paged canvas exists to prevent. Magnifying is deliberately not offered:
     * blowing a small page up to fill a wide pane would misrepresent how much
     * fits on it, and the point of the sheet is that its size means something.
     *
     * The paper width is measured with a PROBE rather than read off the sheet
     * itself: the sheet already carries the zoom this method sets, so
     * measuring it would feed the result back into its own input and settle on
     * whatever the first frame happened to be.
     */
    /**
     * The zoom the author chose, or null to follow the fit.
     *
     *  `fitSheet()` runs on every resize, so without a
     * separate override a chosen zoom would be recomputed away by the next
     * keystroke. Null means "no preference expressed", which is a different
     * state from "chose 100%" -- the latter must survive a resize that the
     * former should follow.
     */
    protected readonly zoomOverride = signal<number | null>(null);

    /** The last computed fit, so the control can show it and step from it. */
    private readonly fittedZoom = signal(1);

    /**
     * Whether the canvas is safe to look at.
     *
     * Tiptap paints the entire document as one continuous column the moment it
     * mounts; the page boundaries only exist once the document fonts have
     * loaded and `repaginate()` has run. Between those two moments the author
     * sees their text unsplit and then watches it jump onto its pages -- the
     * reported "text jumps to the pages it belongs to".
     *
     * Only the PAGED canvas has that gap. An inline editor has no pagination to
     * wait for, so it starts ready and never shows the loader.
     */
    protected readonly canvasReady = signal(false);

    /** The zooms this editor offers. */
    protected readonly zoomRange: ZoomRange = { min: ZOOM_MIN, max: ZOOM_MAX };

    /** Back to following the pane, which is where the canvas starts. */
    protected resetZoom(): void {
        this.zoomOverride.set(null);
        this.fitSheet();
        this.tellPlace();
    }

    /**
     * Ctrl/Cmd + wheel, the gesture every document editor uses.
     *
     * `preventDefault` is load-bearing: without it the BROWSER zooms the whole
     * admin instead, which is both wrong and hard to undo from inside a dialog.
     * A plain wheel is left alone so ordinary scrolling still works.
     */
    protected onWheelZoom(event: WheelEvent): void {
        if (!event.ctrlKey && !event.metaKey) return;

        event.preventDefault();
        // Proportional, not additive: a fixed step is coarse near 25% and
        // sluggish near 400%, where the eye reads zoom as a ratio.
        this.applyZoom(stepZoom(this.zoomNow(), event.deltaY < 0 ? 'in' : 'out', this.zoomRange));
    }

    private readonly scroller = viewChild<ElementRef<HTMLElement>>('editorScroll');

    /** Where the sheet's top-left corner is in the window: in the middle of its desk, under the desk's padding. */
    private sheetCorner(mount: HTMLElement): { x: number; y: number } {
        const desk = mount.getBoundingClientRect();
        return {
            x: desk.left + (desk.width - this.paperPx * this.zoomNow()) / 2,
            y: desk.top + Number.parseFloat(getComputedStyle(mount).paddingTop),
        };
    }

    protected zoomNow(): number {
        return Math.round((this.zoomOverride() ?? this.fittedZoom()) * 1000) / 1000;
    }

    /** The sheet as two fingers meet it; none while it is not laid out, or where the editor has no paper. */
    private pinchedPage(): PinchedPage | null {
        const mount = this.editorMountRef?.nativeElement;
        if (!this.paged() || !mount || this.paperPx <= 0) return null;
        return { corner: this.sheetCorner(mount), scale: this.zoomNow(), min: ZOOM_MIN, max: ZOOM_MAX };
    }

    /** The desk with its sheets, scaled as drawn while the fingers move: about the sheet's corner, the text not laid out again. */
    private drawPinch(drawn: PinchDrawn | null): void {
        const mount = this.editorMountRef?.nativeElement;
        if (!mount) return;
        if (drawn === null) {
            mount.style.removeProperty('transform');
            mount.style.removeProperty('transform-origin');
            return;
        }
        if (mount.style.transform === '') {
            const desk = mount.getBoundingClientRect();
            const corner = this.sheetCorner(mount);
            mount.style.transformOrigin = `${corner.x - desk.left}px ${corner.y - desk.top}px`;
        }
        mount.style.transform = `translate(${drawn.x}px, ${drawn.y}px) scale(${drawn.factor})`;
    }

    /** The fingers lifted: the sheet laid out at the scale reached, which the zoom field shows, the point held back in place. */
    private pinchCame(came: PinchCame): void {
        const mount = this.editorMountRef?.nativeElement;
        const scroller = this.scroller()?.nativeElement;
        if (!mount || !scroller) return;
        if (came.factor !== 1) this.applyZoom(came.scale);
        const by = scrollAfterPinch(came, this.sheetCorner(mount));
        scroller.scrollLeft += by.x;
        scroller.scrollTop += by.y;
    }

    protected applyZoom(next: number): void {
        const clamped = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next));
        this.zoomOverride.set(Math.round(clamped * 1000) / 1000);
        this.fitSheet();
        this.tellPlace();
    }

    /** The person has pressed, typed or scrolled on the pages laid out: from then on they are followed, and taken nowhere. */
    private moved = false;

    /** After a layout: whoever has not moved yet is where they left the text, whoever has is followed. */
    private standAtPlace(): void {
        const place = this.openAt();
        const scroller = this.scroller()?.nativeElement;
        if (this.moved) { this.tellPlace(); return; }
        if (place === null || scroller === undefined || !this.tiptap || !this.canvasReady()) return;
        const { zoom, left = 0 } = place;
        if (zoom !== undefined) {
            this.zoomOverride.set(zoom === 'fit' ? null : Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom / 100)));
            this.fitSheet();
        }
        const drawn = this.zoomNow();
        const height = heightOf(this.tiptap.view, place, drawn);
        scroller.scrollTop = height === null ? 0 : scroller.scrollTop + height - scroller.getBoundingClientRect().top;
        scroller.scrollLeft = left * drawn;
    }

    private tellPlace(): void {
        const scroller = this.scroller()?.nativeElement;
        if (!this.moved || scroller === undefined || !this.tiptap || !this.paged() || !this.canvasReady()) return;
        const drawn = this.zoomNow();
        const chosen = this.zoomOverride();
        this.placeChange.emit({
            ...blockAt(this.tiptap.view, scroller.getBoundingClientRect().top, drawn),
            left: Math.round(scroller.scrollLeft / drawn),
            zoom: chosen === null ? 'fit' : Math.round(chosen * 100),
        });
    }

    /** The page drawn at its zoom, and laid out: for a file that opens and for other paper. */
    private layOut(): void {
        this.fitSheet();
        this.repaginate();
    }

    /**
     * Draws the page at the zoom chosen, or fitted to the pane. NOTHING IS LAID OUT for it: the zoom is a scale put on
     * the finished page, so a page is the same at every one. What stood at the top of the pane stands there after it.
     */
    private fitSheet(): void {
        const host = this.host.nativeElement;
        // The lines of a table are laid out in whole pixels of the screen: another screen, or the browser's own zoom, is
        // another ratio and another layout. The page's zoom is not in it.
        const ratio = String(window.devicePixelRatio || 1);
        if (host.style.getPropertyValue('--cms-screen-ratio') !== ratio) {
            host.style.setProperty('--cms-screen-ratio', ratio);
            if (this.canvasReady()) this.schedulePaginate();
        }
        const geometry = this.pageGeometry();
        const mount = this.editorMountRef?.nativeElement;
        if (!geometry || !mount) return;

        const probe = document.createElement('div');
        probe.style.cssText = 'position:absolute;top:0;left:0;visibility:hidden;pointer-events:none;width:' + geometry.width;
        host.appendChild(probe);
        const paperPx = probe.offsetWidth;
        this.paperPx = paperPx;
        probe.remove();

        // The gutter keeps the sheet's shadow off the scrollbar; without it a
        // page that "just fits" sits flush against the edge and reads clipped.
        // The desk padding comes off too -- `clientWidth` INCLUDES it, so a fit
        // computed without subtracting it sizes the page to space the padding
        // has already taken and the sheet overflows by exactly that much.
        // Measured on the SCROLLER, not the mount: the mount is
        // `width: max-content`, so its clientWidth is how wide the page already
        // IS -- feeding that back in would make the fit agree with whatever it
        // last produced instead of with the space available.
        const scroller = mount.parentElement ?? mount;
        const desk = getComputedStyle(mount);
        const padding = Number.parseFloat(desk.paddingLeft) + Number.parseFloat(desk.paddingRight);
        const available = scroller.clientWidth - padding - SHEET_GUTTER_PX;
        const fitted = fitZoomFor(available, paperPx);

        // A zoom the author set WINS over the fit. Recomputing the fit on every
        // resize is right when nobody has expressed a preference and wrong the
        // moment somebody has -- it would snap their choice away.
        this.fittedZoom.set(fitted);
        const zoom = this.zoomNow();
        const before = Number.parseFloat(host.style.getPropertyValue('--cms-page-zoom')) || zoom;
        const above = scroller.scrollTop - Number.parseFloat(desk.paddingTop);
        host.style.setProperty('--cms-page-zoom', String(zoom));
        if (zoom === before) return;
        if (above > 0) scroller.scrollTop += above * (zoom / before - 1);
        this.turnedTo = null;
        this.followScroll();
    }

    /**
     * Turn the editable column into SHEETS.
     *
     * The user's report was "3 pages on 1 page? Just unusable" -- and it was
     * accurate. A page break was decoration: a grey strip drawn across one
     * sheet that simply kept growing, while a counter in the toolbar said
     * "Page 1 of 3" about something nobody could see. Inserting a page break
     * has to produce a page.
     *
     * ## How
     *
     * ProseMirror keeps one flat list of blocks and a contenteditable cannot be
     * split across containers without breaking editing, so the paper is drawn
     * BEHIND the text instead, and each break is stretched until the content
     * after it starts on the next sheet:
     *
     *   1. walk the breaks in order, measuring where each one falls;
     *   2. the page it ends is at least one page tall -- a short page still
     *      looks like a page -- and taller if its content overran;
     *   3. give the break the height that fills the rest of that page, crosses
     *      the workspace gap, and clears the next page's top margin;
     *   4. emit one absolutely-positioned white box per page behind the text.
     *
     * Measurement happens INSIDE the loop, once per break, because setting a
     * height moves everything below it -- reading all the offsets up front would
     * lay out every page against stale positions.
     *
     * ## The limit, stated rather than hidden
     *
     * Content that simply OVERFLOWS a page is not re-flowed onto the next one;
     * that page's sheet grows instead. Re-flowing means deciding where a
     * paragraph splits, which is Word's decision and not one a browser can make
     * identically -- and guessing it would put a break on screen that the .docx
     * does not have. An explicit break is the author's instruction and is
     * honoured exactly.
     */
    /**
     * Book ONE repagination for the next frame, however many edits ask for it.
     *
     * ## Why this is not just a tidy-up
     *
     * `onUpdate` fires once per ProseMirror transaction, and the naive
     * `requestAnimationFrame(() => this.repaginate())` it used to call books a
     * SEPARATE callback every time. Callbacks queued during one frame all run in
     * the next, so a burst of edits does not coalesce -- it queues. Holding Enter
     * repeats at roughly 30 keys a second, and the moment one repagination costs
     * more than the gap between two keystrokes the queue grows faster than it
     * drains: each entry re-lays-out a document that is longer than the one the
     * entry before it measured, and every one of them rebuilds every sheet and
     * books an `alignPages` frame of its own. The editor stops painting, which is
     * what "it seems like it overloads" describes.
     *
     * Only the LAST of those repaginations could have been right anyway -- the
     * ones before it measured a document that no longer exists. So the fix is
     * not to make them cheaper but to stop asking for them: one frame is
     * booked, later asks in the same frame ride on it, and the work happens once
     * against the final state.
     *
     * Deliberately a frame rather than a longer debounce: the paper must follow
     * the text closely enough that it never looks detached from it, and a frame
     * is already the point at which the DOM the measurement needs has settled.
     */
    private schedulePaginate(): void {
        if (0 !== this.paginateFrame) {
            return;
        }

        this.paginateFrame = requestAnimationFrame(() => {
            this.paginateFrame = 0;
            this.repaginate();
        });
    }

    private repaginate(): void {
        const mount = this.editorMountRef?.nativeElement;
        const geometry = this.pageGeometry();
        const editor = this.tiptap;
        if (!mount || !geometry || !editor) return;

        const surface = mount.querySelector<HTMLElement>('.ProseMirror');
        if (!surface) return;

        const fonts = this.documentFonts;
        if (!fonts) { this.requestDocumentFonts(); return; }

        // The layout engine is an OPTIONAL peer and is fetched, not imported,
        // so the first pass through here may arrive before it does. Same shape
        // as the fonts above: ask for it, return, and this runs again when it
        // lands. A consumer who never installed it never gets past this line,
        // which is what "optional" is supposed to mean.
        const engine = paginationEngine();
        if (!engine) { this.requestPaginationEngine(); return; }
        const { isFlowTable, paginateFlow, MIN_LINE_ROOM_PX } = engine;

        const pagePx  = this.cssLengthToPx(geometry.height);
        const widthPx = this.cssLengthToPx(geometry.width);
        // The document's own frame, not a fixed one. The engine measures with
        // these and the browser lays out with the padding written from the same
        // numbers, so the two cannot part company.
        const margins = pageMarginsOf(geometry);
        const marginPx = {
            top:    this.cssLengthToPx(margins.top),
            right:  this.cssLengthToPx(margins.right),
            bottom: this.cssLengthToPx(margins.bottom),
            left:   this.cssLengthToPx(margins.left),
        };
        if (pagePx <= 0 || widthPx <= 0) return;

        // Publish the numbers the engine is about to measure with, so the
        // browser lays the text out to the same metrics. Reading them back off
        // the DOM instead would let the two drift apart silently.
        const sizePx = this.cssLengthToPx(DOCUMENT_FONT_SIZE);
        const lineHeightPx = fonts.resolve(DOCUMENT_FONT_FAMILY, false, false).font.naturalLineHeight(sizePx);
        const style = this.host.nativeElement.style;
        style.setProperty('--cms-doc-size', sizePx + 'px');
        style.setProperty('--cms-doc-line', lineHeightPx + 'px');

        // Kept, not inlined into paginateFlow: a gap that opens a page inside a
        // table is a spacer ROW, and it has to span the table's grid.
        // The page the floating tables are drawn on and laid out on: the same numbers for both.
        const floatPage = { widthPx, marginLeftPx: marginPx.left, marginRightPx: marginPx.right };
        const numbers = new Map(noteMarksOf(editor.state).map(mark => [mark.pos, mark.number]));
        const items = atFullSize(surface, () => flowBlocksFromDoc(editor.state.doc, {
                noteNumberAt: pos => numbers.get(pos),
                contentWidthPx: widthPx - marginPx.left - marginPx.right,
                floatPage,
                ...this.measureBoxes(surface),
                faceIsLoaded,
                tabs: this.tabSource(),
                // The browser has already laid these out; asking it is both
                // exact and cheaper than modelling what it did.
                //
                // Read at full size (atFullSize, above): the box getBoundingClientRect()
                // reports is then the one of the layout, and agrees with `pagePx`,
                // which comes from a probe outside the page.
                measureHeightAt: (pos: number): number | null => drawnHeightPx(editor.view, pos),
                measurePictureAt: (pos: number): PictureSize | null => {
                    const node = editor.view.nodeDOM(pos);
                    const { width, height } = node instanceof HTMLElement ? node.getBoundingClientRect() : { width: 0, height: 0 };

                    return width > 0 && height > 0 ? { widthPx: width, heightPx: height } : null;
                },
                // Computed lengths are those of the layout, which no zoom enters.
                measureBoxAt: (pos: number): BlockBox | null => {
                    const node = editor.view.nodeDOM(pos);
                    if (!(node instanceof HTMLElement)) return null;

                    const computed = getComputedStyle(node);
                    const px = (value: string): number => {
                        const parsed = Number.parseFloat(value);

                        return Number.isFinite(parsed) ? parsed : 0;
                    };

                    // A block with no readable size is not a block with a size
                    // of zero: report nothing and let it keep the base style
                    // until a pass that can see it.
                    const fontSizePx = px(computed.fontSize);
                    if (fontSizePx <= 0) return null;

                    // `normal` where the browser will not resolve it to a
                    // length -- the engine then uses the face's own natural
                    // line height, which is what `normal` means.
                    const lineHeightPx = Number.parseFloat(computed.lineHeight);

                    return {
                        lineHeightPx: Number.isFinite(lineHeightPx) ? lineHeightPx : null,
                        fontSizePx,
                        bold: (Number.parseInt(computed.fontWeight, 10) || 400) >= 600,
                        spaceBeforePx: px(computed.marginTop),
                        spaceAfterPx: px(computed.marginBottom),
                    };
                },
            }));

        // Before the layout, not after: a family that arrives later re-runs
        // this, and a family that never arrives leaves the base one measuring
        // -- which is the old behaviour and still the honest fallback.
        this.ensureDocumentFonts(editor.state.doc);

        const pagination = paginateFlow(
            items,
            {
                widthPx,
                heightPx:       pagePx,
                marginTopPx:    marginPx.top,
                marginRightPx:  marginPx.right,
                marginBottomPx: marginPx.bottom,
                marginLeftPx:   marginPx.left,
            },
            //  No `lineHeightPx` in the base either. It would answer for
            // every block that states none -- which, after the change in
            // `styled()`, is all of them -- and put the engine straight back on
            // the CSS number. `--cms-doc-line` above is the same face's
            // `naturalLineHeight()`, so nothing about what the browser DRAWS
            // changes here; only what the engine is told.
            {
                fonts,
                base: { fontFamily: DOCUMENT_FONT_FAMILY, fontSizePx: sizePx },
                // No line in a strip between two floating tables narrower than this; the lines it moves are drawn moved.
                minLineRoomPx: MIN_LINE_ROOM_PX,
            },
        );

        // The rows the engine repeated, as the markup of the rows they copy.
        // They ride WITH the gap that opens their page, as widgets at the same
        // position -- so a header takes its own room and nothing has to reserve
        // any for it.
        const repeated = this.repeatedHeaderRows(editor, repeatedHeadersOf(pagination.pages));

        // A gap fills what is left of the page it ends, crosses the workspace,
        // and re-establishes the next page's top margin -- the same arithmetic
        // the DOM version did, over the engine's coordinates instead of the
        // browser's.
        const gaps: PageGap[] = [];
        const floatsByPage = floatsOfPages(items, pagination.pages);
        for (const start of pagination.pageStarts) {
            if (null === start.at) continue;

            // How far down the PREVIOUS page its content actually reached --
            // whichever of its text and its table rows ended lower. A page of
            // nothing but a table has no lines at all, and measuring only those
            // makes it look empty: the gap then comes out a whole page tall.
            const previous = pagination.pages[start.page - 1];
            const lastLine = previous.lines.at(-1);
            const lastRow  = previous.rows.at(-1);
            const usedTo   = Math.max(
                undefined === lastLine ? marginPx.top : lastLine.yPx + lastLine.heightPx,
                undefined === lastRow ? marginPx.top : lastRow.yPx + lastRow.heightPx,
            );
            // Fill out the page that ends, cross the workspace, and re-establish
            // the NEXT page's top margin -- which is why this side and not
            // another. Nothing is added for a repeated header: it is a ROW of
            // the same table, drawn after this gap, and it takes its own room.
            const heightPx = pagePx - usedTo + SHEET_GAP_PX + marginPx.top;

            // A page that begins at a table ROW is opened by a spacer ROW, not
            // by a block: a block between two rows is hoisted out of the table
            // by the parser, and a block inside one CELL grows that cell alone
            // and tears the row in half across the seam.
            const table = undefined === start.rowIndex ? undefined : items[start.blockIndex];
            const at = undefined === start.rowIndex
                ? pageOpensAt(editor.state.doc, start.at, start.insideBlock ? undefined : items[start.blockIndex],
                    floatsByPage[start.page])
                : rowPositionOf(editor.state.doc, start.blockIndex, start.rowIndex);
            // The row is gone for a frame after an edit removed it; there is
            // nothing to hang this page's gap on until the next measurement.
            if (null === at) continue;

            const headerRows = repeated.get(start.page);
            gaps.push({
                pos: at,
                heightPx,
                page: start.page,
                ...(undefined !== table && isFlowTable(table)
                    ? { columns: table.columnWidthsPx.length }
                    : {}),
                ...(undefined === headerRows ? {} : { headerRows }),
            });
        }

        // A floating table is drawn where the engine put it: one placed from the page or the margin down from its
        // paragraph by its place on the page less where that paragraph's first line landed; one placed from the text by
        // its own offset, kept below the page's top margin as the engine keeps it.
        const downPx: Record<number, number> = {};
        const placedFloats: FloatOnPage[] = [];
        const bands: Record<number, TextBand> = {};
        const linesOf = pagination.pages.map((page) => page.lines.map((line): LineOnPage => {
            const topPx = line.yPx + (line.dropPx ?? 0);
            const endPx = line.yPx + line.heightPx;
            return { topPx, lettersEndPx: Math.min(endPx, topPx + (line.lettersPx ?? Infinity)), endPx };
        }));
        items.forEach((item, index) => {
            const floats = isFlowTable(item) ? [] : item.floats ?? [];
            if (floats.length === 0) return;
            const page = pagination.pages.findIndex((p) => p.lines.some((line) => line.paragraphIndex === index));
            const first = pagination.pages[page]?.lines.find((line) => line.paragraphIndex === index);
            if (undefined === first) return;
            for (const placed of floats) {
                const from = floatTableAt.get(placed);
                if (undefined === from) continue;
                downPx[from.offset] = from.float.v === 'text'
                    ? textAnchoredDownPx(from.float, marginPx.top, first.yPx)
                    : pageAnchoredDownPx(from.float, marginPx.top, first.yPx);
                placedFloats.push({
                    offset: from.offset,
                    page,
                    side: floatDrawing(from.float, placed.widthPx, floatPage).side,
                    paragraphPx: first.yPx,
                    topPx: first.yPx + downPx[from.offset] - placed.marginTopPx,
                    heightPx: placed.heightPx,
                    footPx: first.yPx + downPx[from.offset] + placed.heightPx + placed.marginBottomPx,
                    apart: from.float.overlapNever,
                });
                const topPx = first.yPx + downPx[from.offset];
                const band = textBand(topPx - placed.marginTopPx, topPx + placed.heightPx + placed.marginBottomPx, linesOf[page] ?? []);
                if (band !== null) bands[from.offset] = band;
            }
        });
        const drawnFloatPage = { ...floatPage, downPx, boxes: sharedRoom(placedFloats), bands,
            beside: tablesBeside(items, pagination.pages, (placed) =>
                floatDrawing(floatTableAt.get(placed)!.float, placed.widthPx, floatPage).side) };

        // Meta only: the document does not change, so this neither enters the
        // undo history nor re-triggers onUpdate.
        //  ONE transaction, both metas. Two dispatches in a frame means the
        // second re-renders what the first drew, which is how the first attempt
        // at this lost every attribute it had just set.
        editor.view.dispatch(
            editor.state.tr
                .setMeta(paginationKey, gaps)
                .setMeta(lineBoxKey, lineBoxesFrom(items, pagination.pages))
                .setMeta(tabWidthKey, tabWidthsFrom(items, pagination.pages))
                .setMeta(lineDropKey, pagination.lineDrops)
                .setMeta(tableFloatPageKey, drawnFloatPage)
                .setMeta('addToHistory', false),
        );
        this.unpushFloats(editor, surface, drawnFloatPage);

        this.pagePitchPx = pagePx + SHEET_GAP_PX;
        this.pageHeightPx = pagePx;

        // Page one starts at the top of the document; the rest start where the
        // engine says they do. The counter and goToPage() read this, so both
        // now describe REFLOW as well as the breaks the author placed.
        this.pageStarts.set([0, ...pagination.pageStarts.map((start) => start.at ?? 0)]);

        // An explicit break is an instruction, not content: any height it kept
        // from an earlier pass would be space the engine never accounted for.
        for (const element of Array.from(surface.querySelectorAll<HTMLElement>('.cms-page-break'))) {
            element.style.height = '';
        }

        // One sheet per page the ENGINE found, at the pitch the gaps enforce --
        // no measuring, because the position of every page is now known before
        // the browser lays anything out.
        // The flow has to reach the bottom of the LAST SHEET. The
        // sheets are absolutely positioned and contribute no height, and a
        // final page is usually mostly empty -- measured, the text ended 580px
        // above the paper it sits on. The scrollable area therefore stopped
        // short of the page, so the desk's bottom padding had nothing to sit
        // below and the last sheet ran off the end of the canvas.
        const documentHeightPx = pagination.pages.length * (pagePx + SHEET_GAP_PX) - SHEET_GAP_PX;
        surface.style.minHeight = documentHeightPx + 'px';
        style.setProperty('--cms-paper-height', documentHeightPx + 'px');

        // In the same frame as the layout: a page is never seen where the next frame would not leave it.
        alignPages(editor.view, this.pagePitchPx, marginPx.top);

        // The pages exist from here on, so the canvas is safe to reveal. Set
        // AFTER the sheets are built rather than at the top of this method:
        // revealing before the paper is drawn would trade a text jump for a
        // flash of unpapered text, which is the same defect wearing a hat.
        this.canvasReady.set(true);

        const layer = this.sheetLayer(mount);
        layer.style.height = documentHeightPx + 'px';
        layer.replaceChildren(...pagination.pages.map((_page, index) => {
            const sheet = document.createElement('div');
            sheet.className = 'cms-editor__sheet';
            sheet.style.top = (index * (pagePx + SHEET_GAP_PX)) + 'px';
            sheet.style.height = pagePx + 'px';
            return sheet;
        }));
        this.standAtPlace();
    }

    /** The `<tr>` ProseMirror drew for one row of one table, or null. */
    private rowElement(editor: Editor, blockIndex: number, rowIndex: number): HTMLElement | null {
        const at = rowPositionOf(editor.state.doc, blockIndex, rowIndex);
        const node = null === at ? null : editor.view.nodeDOM(at);

        return node instanceof HTMLElement ? node : null;
    }

    /**
     * Each repeated header as the MARKUP of the rows it copies, by page.
     *
     * A clone of the author's own `<tr>`, so the columns, borders, backgrounds
     * and text are the ones on the screen and cannot drift from them; a replica
     * built from the model would be a second renderer to keep in step with the
     * first. Rebuilt on every repagination, so editing the header changes every
     * copy of it at once.
     *
     *  It is drawn as a ROW of the table it belongs to, which is what makes
     * the columns line up by construction -- `colspan` included -- and what
     * lets every rule the real header is dressed by reach the copy. A copy
     * drawn beside the table instead has to be positioned, sized and dressed
     * from the outside, and each of those is a chance to disagree with it.
     */
    /**
     * Draw the line box the ENGINE computed, instead of the one CSS picks.
     *
     * ## Why this is not "set line-height and be done"
     *
     * The engine's rule is `max(ascender + lineGap) + max(-descender)` -- each
     * side of the baseline maxed on its own, measured against LibreOffice at
     * 11 of 11. CSS has a different model: it gives every inline box
     * the stated height by splitting the leading HALF above and HALF below ITS
     * OWN content area, so two faces on one line end up at different offsets
     * and their union is taller than either.
     *
     * MEASURED with `tools/line-box-probe.html` at 11pt, px, against the
     * engine's H for the same runs:
     *
     *     line-height: normal (before)   17.600 / 18.400 / 18.400
     *     H on the block only            17.900 / 19.975 / 19.700
     *     H on block AND runs            17.900 / 19.975 / 19.700
     *     runs at 0, block at H          17.900 / 18.375 / 18.100
     *     the engine's H                 17.904 / 18.369 / 18.097
     *
     * ...for Carlito alone, Carlito + Liberation Mono, Liberation Serif + Mono.
     * Only the fourth row lands, and it lands within 0.006px.
     *
     *  The error ran in BOTH directions before this. A single-face page drew
     * 0.304px SHORT a line and a serif+mono page 0.303px LONG -- which is
 * exactly the measured "ends 17.1px above the bottom margin" and "8.5px below
     * it". One change, both pages.
     *
     * ##  What it does NOT reach
     *
     * `PlacedLine.paragraphIndex` indexes the TOP-LEVEL flow items, so a table
     * is one item and the paragraphs inside its cells are not among them. They
     * keep what they had, which is why the CSS is scoped by the attribute this
     * sets rather than written against `.ProseMirror p`: a rule that zeroed
     * runs the engine never measured would leave those cells drawing an
     * inherited number and call it a fix.
     *
     *  And CSS has ONE line-height per block. A paragraph whose LINES use
     * different face sets is drawn on its tallest, which is the only choice
     * that cannot make text overlap.
     *
     * ## It settles rather than oscillates
     *
     * Setting this changes the block's rendered height, and the next pass
     * measures that. It converges anyway: a paragraph's engine line box is
     * computed from its runs' FONT METRICS and size, not from the height the
 * browser reported -- `styled()` stopped passing that -- so the
     * second pass computes the same number and writes it again.
     */
    private repeatedHeaderRows(
        editor: Editor,
        headers: readonly RepeatedHeader[],
    ): Map<number, string[]> {
        const rows = new Map<number, string[]>();

        for (const header of headers) {
            const markup: string[] = [];
            for (const rowIndex of header.rowIndexes) {
                const source = this.rowElement(editor, header.blockIndex, rowIndex);
                if (null === source) continue;

                const clone = source.cloneNode(true) as HTMLElement;
                for (const cell of Array.from(clone.querySelectorAll('.selectedCell'))) {
                    cell.classList.remove('selectedCell');
                }
                // A repeated header is the SAME row drawn again, not a second
                // occurrence -- which is the engine's own rule: it skips a
                // repeated row when collecting the notes a page owes. A marker
                // here would be a number no note in the list answers to.
                for (const marker of Array.from(clone.querySelectorAll('sup[data-footnote]'))) {
                    marker.remove();
                }
                markup.push(clone.outerHTML);
            }

            if (0 !== markup.length) {
                rows.set(header.page, markup);
            }
        }

        return rows;
    }

    /**
     * Ask for any face this document names that has not been fetched.
     *
     * Returns immediately when there is nothing new, which is every keystroke
     * in a document that uses one family. When something IS new the catalogue
     * grows and the layout runs again -- the pages before that used the base
     * face, and are wrong, which is exactly why this re-runs rather than
     * leaving them.
     */
    private ensureDocumentFonts(doc: ProseMirrorNode): void {
        const fresh = fontFamiliesIn(doc).filter((family) => !this.requestedFamilies.has(family));
        if (0 === fresh.length) {
            return;
        }

        for (const family of fresh) {
            this.requestedFamilies.add(family);
        }

        loadDocumentFonts([...this.requestedFamilies])
            .then((fonts) => {
                this.documentFonts = fonts;
                this.repaginate();
            })
            .catch((error: unknown) => {
                console.error('[coolms-editor] a document font failed to load; pages may break early', error);
            });
    }

    /**
     * Fill the font select from the manifest.
     *
     * Names only -- no face is fetched here. The bytes arrive per family when a
     * document actually names one, which is what keeps the 7.2MB set off the
     * critical path.
     *
     * A failure leaves the select at "Default" and says so: offering a family
     * whose metrics we could not confirm is the defect this replaced.
     */
    private requestOfferedFamilies(): void {
        Promise.all([loadPaginationEngine(), loadFontManifest()])
            .then(([engine, manifest]) => this.fontFamilies.set(engine.offeredFontFamilies(manifest)))
            .catch((error: unknown) => {
                console.error('[coolms-editor] the font manifest failed to load; only the default family is offered', error);
            });
    }

    /**
     * Fetch the document faces once, then lay out again.
     *
     * Deliberately not awaited before the editor mounts: an author can type
     * immediately and the paper appears when the fonts arrive. A failure leaves
     * the canvas unpaginated rather than breaking the editor -- being unable to
     * draw page boundaries is not a reason to be unable to write.
     */
    /**
     * Fetch the optional layout engine, once, then lay out again.
     *
     * Mirrors {@link requestDocumentFonts} deliberately: `repaginate()` has
     * two things it cannot proceed without, and both are asked for the same
     * way so neither becomes a special case. The error is logged once and the
     * canvas simply stays unpaginated -- which is the correct outcome for a
     * peer the consumer chose not to install.
     */
    private requestPaginationEngine(): void {
        if (this.engineRequested) return;
        this.engineRequested = true;

        loadPaginationEngine()
            .then(() => this.repaginate())
            .catch((error: unknown) => {
                console.error('[coolms-editor] @coolms/document-engine is not installed; the paged canvas will not paginate', error);
            });
    }

    private requestDocumentFonts(): void {
        if (this.fontsRequested) return;
        this.fontsRequested = true;

        loadDocumentFonts([DOCUMENT_FONT_FAMILY])
            .then((fonts) => {
                this.documentFonts = fonts;
                this.repaginate();
            })
            .catch((error: unknown) => {
                console.error('[coolms-editor] document fonts failed to load; the paged canvas will not paginate', error);
            });
    }

    /**
     * The boxes the engine cannot see: a cell's padding and rule, a list's
     * indent, and the margins under the paragraphs inside both.
     *
     * Read from REAL elements so the CSS stays the only place each value is
     * written: a constant here would be the same number twice, and a couple of
     * pixels a row is a whole page every forty rows.
     *
     * Falls back to nothing when the document has no table to measure -- in which
     * case no table is being laid out either.
     */
    private measureBoxes(surface: HTMLElement): {
        cellPaddingPx: number;
        cellBorderPx: number;
        cellBorderStyle: BorderStyle;
        cellBorderColorHex: string;
        cellParagraphSpaceAfterPx: number;
        listIndentPx: number;
        listParagraphSpaceAfterPx: number;
        listSpaceAfterPx: number;
    } {
        const px = (value: string): number => {
            const parsed = parseFloat(value);

            return Number.isFinite(parsed) ? parsed : 0;
        };
        // The engine knows four looks; a cell drawn in any other is drawn as a
        // line, which is what every one of them is as far as ROOM goes.
        const borderStyle = (value: string | undefined): BorderStyle =>
            'dashed' === value || 'dotted' === value || 'double' === value ? value : 'solid';
        // `getComputedStyle` answers rgb()/rgba(); the model states #RRGGBB.
        // The alpha is dropped -- a rule's room does not depend on it, and a
        // hex colour has nowhere to keep it.
        const hex = (value: string | undefined): string => {
            const parts = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(value ?? '');

            return null === parts
                ? '#000000'
                : '#' + parts.slice(1, 4)
                    .map((part) => Number(part).toString(16).padStart(2, '0'))
                    .join('');
        };

        const cell = surface.querySelector('td, th');
        const cellStyle = null === cell ? null : getComputedStyle(cell);
        // A paragraph inside a cell is styled differently from one in the body.
        // Read it rather than assume.
        //
        // These stay measured from ONE representative element while a top-level
        // block is measured individually (`measureBoxAt`), because a cell's
        // paragraphs are not the document's children: reaching each of them
        // through `nodeDOM` is a walk per paragraph per row, and every
        // paragraph in a cell answers the same. A body block does not -- an h1,
 // a `p` and a blockquote all differ, and believing otherwise was that defect.
        const cellParagraph = cell?.querySelector('p') ?? null;

        const list = surface.querySelector('ul, ol');
        const listStyle = null === list ? null : getComputedStyle(list);
        const listParagraph = list?.querySelector('li > p') ?? null;


        return {
            //  PADDING ONLY, and the border reported beside it. This was
            // half of padding PLUS borders, and the engine applies it to both
            // sides of every row -- so a rule that `border-collapse` shares
            // between two rows was counted twice, and the engine's row came out
            // 42.90px against the browser's 41.69. The engine keeps a rule's
            // room itself, given the width.
            cellPaddingPx: null === cellStyle
                ? 0
                : (px(cellStyle.paddingTop) + px(cellStyle.paddingBottom)) / 2,
            cellBorderPx: null === cellStyle ? 0 : px(cellStyle.borderTopWidth),
            cellBorderStyle: borderStyle(cellStyle?.borderTopStyle),
            cellBorderColorHex: hex(cellStyle?.borderTopColor),
            cellParagraphSpaceAfterPx: null === cellParagraph
                ? 0
                : px(getComputedStyle(cellParagraph).marginBottom),
            // The list's padding is its indent per level, and its margin lands
            // once after the whole list rather than after each item.
            listIndentPx: null === listStyle ? 0 : px(listStyle.paddingLeft),
            listParagraphSpaceAfterPx: null === listParagraph
                ? 0
                : px(getComputedStyle(listParagraph).marginBottom),
            listSpaceAfterPx: null === listStyle ? 0 : px(listStyle.marginBottom),
        };
    }

    /**
     * Each floating table drawn where the layout put it, also where CSS moved it lower: a table moved down from its
     * paragraph by a top margin is moved down whole where earlier floats leave its box too little room at the
     * paragraph (floatPushPx). The push comes off its margin and the floats are drawn again, ONCE per layout pass:
     * the redraw is a meta transaction, which never starts another pass (only a document change does), and a table
     * still pushed after it is left where it is and named in one debug line. A second correction would chase a layout
     * that moves under it. Only ever a push down: nothing here lifts a table.
     */
    private unpushFloats(editor: Editor, surface: HTMLElement, drawn: FloatPage): void {
        const pushes = (page: FloatPage): Record<number, number> => atFullSize(surface, () => {
            const found: Record<number, number> = {};
            for (const [offset, down] of Object.entries(page.downPx ?? {})) {
                const wrapper = editor.view.nodeDOM(Number(offset));
                if (!(wrapper instanceof HTMLElement) || !wrapper.hasAttribute('data-floating')) continue;
                const pushed = floatPushPx(wrapper, down);
                // Sub-pixel drift is not worth a redraw.
                if (pushed >= 0.5) found[Number(offset)] = Math.round(pushed * 100) / 100;
            }
            return found;
        });

        const pushed = pushes(drawn);
        if (Object.keys(pushed).length === 0) return;
        const downPx: Record<number, number> = { ...(drawn.downPx ?? {}) };
        for (const [offset, by] of Object.entries(pushed)) {
            downPx[Number(offset)] = (downPx[Number(offset)] ?? 0) - by;
        }
        const corrected = { ...drawn, downPx };
        editor.view.dispatch(editor.state.tr.setMeta(tableFloatPageKey, corrected).setMeta('addToHistory', false));

        const still = pushes(corrected);
        if (Object.keys(still).length > 0) {
            console.debug('[coolms-editor] floating tables still pushed after one correction, left as drawn (position: px)', still);
        }
    }

    /** The paper layer, created once and kept as the mount's first child. */
    private sheetLayer(mount: HTMLElement): HTMLElement {
        const existing = mount.querySelector<HTMLElement>(':scope > .cms-editor__sheets');
        if (existing) return existing;

        const layer = document.createElement('div');
        layer.className = 'cms-editor__sheets';
        layer.setAttribute('aria-hidden', 'true');
        mount.prepend(layer);

        return layer;
    }

    /** How wide the text of the page is by the document's own numbers, or null without a page. The zoom has no part in it. */
    private textWidthPx(): number | null {
        const geometry = this.pageGeometry();
        if (null === geometry) return null;
        const margins = pageMarginsOf(geometry);
        const px = this.cssLengthToPx(geometry.width) - this.cssLengthToPx(margins.left) - this.cssLengthToPx(margins.right);

        return px > 0 ? px : null;
    }

    /**
     * Resolve a CSS length (297mm, 11pt) to px, which only the browser can do.
     *
     * Measured with getBoundingClientRect rather than offsetHeight, which is an
     * INTEGER: 11pt is 14.667px and offsetHeight calls it 15. Both the engine
     * and the canvas would then use 15 and agree with each other while
     * disagreeing with the .docx, where 11pt means 11pt -- a third of a pixel per
     * line that becomes a whole line somewhere down a long document.
     */
    private cssLengthToPx(length: string): number {
        const host = this.host.nativeElement;
        const probe = document.createElement('div');
        probe.style.cssText = 'position:absolute;top:0;left:0;visibility:hidden;pointer-events:none;height:' + length;
        host.appendChild(probe);
        const px = probe.getBoundingClientRect().height;
        probe.remove();

        return px;
    }

    /**
     * How many sheets the document has: one, plus one per EXPLICIT page break.
     *
     * Deliberately counted from the DOCUMENT, not from measuring the rendered
     * height against the sheet. A measured count would be the browser's opinion
     * about where Word will break, and it would be wrong -- different
     * line-breaking, different font metrics. This count is one an author can
     * act on, because it only reflects breaks they placed themselves.
     */
    readonly pageCount = computed<number>(() => this.pageStarts().length);

    /** The page a person looks at, as it was last scrolled to (`pageInView`). */
    private readonly pageSeen = signal(1);

    /** The page the number names: it follows the scroll, wherever the caret is. */
    readonly currentPage = computed<number>(() => Math.min(this.pageSeen(), this.pageCount()));

    /** Where the desk stands since a page was turned to; null once a person scrolled on. */
    private turnedTo: number | null = null;

    /** Where the pages lie on the desk as it is drawn now; null while there are none. */
    private pagesSeen(): PagesSeen | null {
        const scroller = this.scroller()?.nativeElement;
        const mount = this.editorMountRef?.nativeElement;
        if (!scroller || !mount || this.pagePitchPx <= 0) return null;
        const zoom = this.zoomNow();
        return {
            count: this.pageCount(),
            firstPx: Number.parseFloat(getComputedStyle(mount).paddingTop),
            pagePx: this.pageHeightPx * zoom,
            pitchPx: this.pagePitchPx * zoom,
            scrolledPx: scroller.scrollTop,
            roomPx: scroller.clientHeight,
            allPx: scroller.scrollHeight,
        };
    }

    private followScroll(): void {
        const seen = this.pagesSeen();
        if (seen === null) return;
        // The step a page was turned with, and a last page that cannot come to the top, leave the number where it is.
        if (this.turnedTo !== null && Math.abs(seen.scrolledPx - this.turnedTo) < 1) return;
        this.turnedTo = null;
        this.pageSeen.set(pageInView(seen));
    }

    /**
     * Turn to page `n`: its sheet comes to the top of the desk and the caret to its beginning, so the author can start
     * typing on the page they navigated to. `focus(position)` is what resolves the position safely: the offset after a
     * break is a block boundary, not a text position, and setting a text selection there directly throws when the next
     * node is another break.
     */
    goToPage(n: number): void {
        const editor = this.tiptap;
        if (!editor) return;

        // Straight from the engine, so a page reached by REFLOW is navigable
        // exactly like one the author broke to.
        const starts = this.pageStarts();
        const page = Math.min(Math.max(n, 1), starts.length);
        const target = starts[page - 1];
        const seen = this.pagesSeen();

        // Page 1 starts at position 0 -- and Tiptap's focus() treats a FALSY
        // position as "no position given", i.e. keep the current selection. So
        // focus(0) is a silent no-op and the one page you can never navigate
        // back to is the first. 'start' says the same thing in a form the API
        // does not throw away.
        editor.chain().focus(0 === target ? 'start' : target, { scrollIntoView: seen === null }).run();
        const scroller = this.scroller()?.nativeElement;
        if (seen === null || !scroller) return;
        // A strip of the desk stays above the sheet, so that it is seen to begin there.
        scroller.scrollTop = page === 1 ? 0 : seen.firstPx + (page - 1) * seen.pitchPx - (seen.pitchPx - seen.pagePx) / 2;
        this.turnedTo = scroller.scrollTop;
        this.pageSeen.set(page);
    }

    /**
     * Offered by NAME, not measured from the system, and READ FROM THE
     * MANIFEST rather than typed out.
     *
     * The name is what lands in the .docx, and the .docx is opened somewhere
     * else -- so the useful list is the one Word and LibreOffice both resolve,
     * not whatever happens to be installed on the author's machine.
     *
     *  A literal here drifts, and silently. It offered Georgia, Verdana and
     * Tahoma, which the platform vendors nothing for: `familyOf` returned null,
     * so `faceIsLoaded` was false forever, so the flow mapper never named the
     * family and the ENGINE measured Carlito -- while CSS painted whatever the
     * machine had and LibreOffice printed Noto. Three faces, one run. Deriving
     * the list means installing a family is a manifest entry and nothing else.
     *
     * Empty until the manifest lands, which is one small JSON on init: a select
     * showing a font the platform cannot measure is the bug being fixed, so
     * showing none for a moment is the honest failure.
     */
    protected readonly fontFamilies = signal<readonly string[]>([]);

    /**
     * The file's own paragraph styles, as the server read them (`paragraphStyles` of the document's read): a select of
     * them stands before the font where the editor offers fonts. Empty draws none.
     */
    readonly paragraphStyles = input<readonly DocumentParagraphStyle[]>([]);
    private readonly stylesById = computed(() => stylesById(this.paragraphStyles()));

    /** The styles as the side panel shows them, each with its sample. */
    protected readonly styleEntries = computed(() => styleEntriesOf(this.paragraphStyles(), this.documentDefaults()?.fontSizePt ?? null));

    private readonly offersStyles = computed(() => this.offersFonts() && !this.readOnly() && this.paragraphStyles().length > 0);
    /** The panel of the styles as the person left it; closed where there are none to choose from. */
    protected readonly stylePanel = linkedSignal<SidePanelState>(() => this.offersStyles()
        ? untracked(() => this.injector.get(SidePanelKeeper).read('word', 'tiles'))
        : { open: false, mode: 'tiles', width: SIDE_PANEL_RANGE.start });

    protected keepStylePanel(state: SidePanelState): void {
        this.stylePanel.set(state);
        this.injector.get(SidePanelKeeper).keep('word', state);
    }

    /** The samples are written in the fonts of the styles, also in those no text of the document has yet. */
    private readonly sampleFonts = effect(() => {
        if (!this.stylePanel().open) return;
        const families = this.styleEntries().flatMap(style => style.look?.fontFamily ?? []);
        if (families.length > 0) loadDocumentFonts([...new Set(families)]).catch(() => undefined);
    });

    /** From the panel the keys go back to where the caret was. */
    protected backToText(): void {
        this.tiptap?.commands.focus();
    }

    /**
     * The document's own default font and size (`documentDefaults` of the read): what a run with nothing of its own and
     * nothing inherited is drawn in. Null for a host whose content is not a Word document; its boxes then offer
     * "Default".
     */
    readonly documentDefaults = input<{ readonly fontFamily: string; readonly fontSizePt: number } | null>(null);

    /** The id of the style a paragraph with none of its own takes; empty when the file names none. */
    protected defaultParagraphStyle(): string {
        return this.paragraphStyles().find(style => true === style.default)?.id ?? '';
    }

    /**
     * The document's default tab interval in twips (`defaultTabStop` of the read; Word's 720 when the file states
     * none): where a tab goes past a paragraph's last stop.
     */
    readonly defaultTabStop = input<number | null>(null);

    /**
     * How the file numbers its footnotes and endnotes (`noteNumbering` of the read and of its sections), drawn at their
     * marks. Null for a document that says nothing of it: footnotes then count 1, 2, 3 and endnotes i, ii, iii.
     */
    readonly noteNumbering = input<DocumentNoteNumbering | null>(null);

    /** Every note's mark with the number it shows, at the start and at each change: for a list of the notes. */
    readonly noteMarks = output<readonly NoteMark[]>();

    /** Each style's stops by id, and the default interval, as the layout asks for them. */
    private tabSource(): TabSource {
        const byStyle = new Map(this.paragraphStyles().map(style => [style.id, parseTabTokens(style.tabs)]));
        return {
            styleTabs: (styleId: string) => byStyle.get(styleId) ?? [],
            defaultTabPx: defaultTabPx(null === this.defaultTabStop() ? null : String(this.defaultTabStop())),
        };
    }

    /** The paragraph style at the cursor, its id; empty for none. */
    protected paragraphStyle(): string {
        this.stateTick();
        if (!this.tiptap) return '';
        const { $from } = this.tiptap.state.selection;
        for (let depth = $from.depth; depth > 0; depth--) {
            const style = ($from.node(depth).attrs as { paragraphStyle?: string | null }).paragraphStyle;
            if (style) return style;
        }
        return this.defaultParagraphStyle();
    }

    /** The line spacing of the paragraph the caret is in, as the page draws it: single where nothing states one. */
    private lineAtCaret(): { readonly value: number; readonly rule: 'auto' | 'exact' | 'atLeast' } {
        this.stateTick();
        const $from = this.tiptap?.state.selection.$from;
        for (let depth = $from?.depth ?? 0; depth > 0; depth--) {
            const line = $from!.node(depth).isTextblock ? paragraphSpacing($from!.node(depth))?.line : undefined;
            if (line !== undefined) return line;
        }

        return { value: 240, rule: 'auto' };
    }

    protected isLineSpacing(node: EditorToolbarNodeManifest): boolean {
        const { value, rule } = this.lineAtCaret();

        return rule === 'auto' && node.actionParams['lineSpacing'] === value;
    }

    /** A line spacing of the file that the list does not offer: so many lines, or a height in points; '' for one it offers. */
    protected otherLineSpacing(nodes: readonly EditorToolbarNodeManifest[]): string {
        if (nodes.some((node) => this.isLineSpacing(node))) return '';
        const { value, rule } = this.lineAtCaret();

        return rule === 'auto' ? String(Math.round(value / 2.4) / 100) : `${rule === 'atLeast' ? 'At least ' : ''}${value / 20} pt`;
    }

    protected setLineSpacing(nodes: readonly EditorToolbarNodeManifest[], id: string): void {
        const node = nodes.find((one) => one.id === id);
        if (node !== undefined) this.dispatch(node);
    }

    protected hasParagraphStyle(id: string): boolean {
        return this.paragraphStyles().some(style => style.id === id);
    }

    protected setParagraphStyle(id: string): void {
        const chain = this.tiptap?.chain().focus() as unknown as Record<string, (value: string | null) => { run: () => boolean }> | undefined;
        chain?.['setParagraphStyle']?.call(chain, id === '' ? null : id).run();
    }

    /** The mark's attributes at the cursor, recomputed on every selection change. */
    private textStyleAttrs(): Partial<TextStyleAttributes> {
        // Same dependency isActive() takes: without it these read once and then
        // never again, so the controls would show the first cell's font
        // forever.
        this.stateTick();

        return (this.tiptap?.getAttributes('coolmsTextStyle') ?? {}) as Partial<TextStyleAttributes>;
    }

    /**
     * What the caret's run inherits: its character style's resolved values when it has one, else its paragraph's or
     * heading's. Null where the server declared nothing.
     */
    private inheritedAtCaret(): InheritedRunValues | null {
        const own = parseInherited(this.textStyleAttrs().inherited);
        if (own !== null || !this.tiptap) return own;
        const { $from } = this.tiptap.state.selection;
        for (let depth = $from.depth; depth > 0; depth--) {
            const raw = ($from.node(depth).attrs as { inherited?: string | null }).inherited;
            if (raw) return parseInherited(raw);
        }
        return null;
    }

    /** The run's own family, else the one it inherits (shown lighter). */
    protected fontFamily(): string {
        return this.textStyleAttrs().fontFamily ?? this.inheritedAtCaret()?.fontFamily ?? this.documentDefaults()?.fontFamily ?? '';
    }

    protected fontFamilyInherited(): boolean {
        return !this.textStyleAttrs().fontFamily && '' !== this.fontFamily();
    }

    /** The run's own size, else the one it inherits (shown lighter). */
    protected fontSize(): string {
        const size = this.textStyleAttrs().fontSize ?? this.inheritedAtCaret()?.fontSize ?? this.documentDefaults()?.fontSizePt;

        return null === size || undefined === size ? '' : String(size);
    }

    protected fontSizeInherited(): boolean {
        return !this.textStyleAttrs().fontSize && '' !== this.fontSize();
    }

    /** The run's own colour, else the one it inherits (shown lighter). */
    protected fontColor(): string {
        return this.textStyleAttrs().color ?? this.inheritedAtCaret()?.color ?? '';
    }

    protected fontColorInherited(): boolean {
        return !this.textStyleAttrs().color && !!this.inheritedAtCaret()?.color;
    }

    protected setFontFamily(value: string): void {
        this.applyTextStyle({ fontFamily: '' === value ? null : value });
    }

    protected setFontSize(value: string): void {
        const size = Number.parseFloat(value);
        this.applyTextStyle({ fontSize: Number.isFinite(size) && size > 0 ? size : null });
    }

    protected setFontColor(value: string): void {
        this.applyTextStyle({ color: '' === value ? null : value });
    }

    protected fontHighlight(): string {
        return this.textStyleAttrs().background ?? '';
    }

    protected setFontHighlight(value: string): void {
        this.applyTextStyle({ background: '' === value ? null : value });
    }

    protected clearFont(): void {
        this.tiptap?.chain().focus().unsetCoolmsTextStyle().run();
        this.stateTick.update((t: number) => t + 1);
    }

    /**
     * `focus()` first, always. A toolbar click moves focus to the button, and a
     * command applied without restoring the selection lands nowhere -- the
     * classic "the button does nothing" bug in a rich-text toolbar.
     */
    private applyTextStyle(attrs: Partial<TextStyleAttributes>): void {
        this.tiptap?.chain().focus().setCoolmsTextStyle(attrs).run();
        this.stateTick.update((t: number) => t + 1);
    }

    /** A stored picture, asked for as the person signed in; null when they may not have it or it is gone. */
    private async storedPicture(address: string): Promise<Blob | null> {
        const http = this.injector.get(HttpClient, null);
        if (http === null) return null;

        return firstValueFrom(http.get(address, { responseType: 'blob' }).pipe(catchError(() => of(null))));
    }

    /** The height the page leaves for the text, in points; null for a content without pages. */
    private tallestPicture(): number | null {
        const page = this.pageGeometry();
        if (page === null) return null;
        const measure = document.createElement('div');
        measure.style.cssText = 'position:absolute;visibility:hidden;width:0';
        this.host.nativeElement.append(measure);
        const pixels = (length: string): number => {
            measure.style.height = length;

            return measure.offsetHeight;
        };
        const height = pixels(page.height) - pixels(page.margins?.top ?? '20mm') - pixels(page.margins?.bottom ?? '20mm');
        measure.remove();

        return height > 0 ? height * 0.75 : null;
    }

    /** Whether a tool is on or off at the caret. A table is put in, not switched on: marked, its button would say that a press takes the table away. */
    protected knowsState(node: EditorToolbarNodeManifest): boolean {
        return node.stateKeys.length > 0 && node.id !== 'block:table';
    }

    isActive(node: EditorToolbarNodeManifest): boolean {
        // Touch the tick so the template re-evaluates on selection updates.
        this.stateTick();
        const editor = this.tiptap;
        if (!editor || !this.knowsState(node)) return false;
        for (const key of node.stateKeys) {
            // `[attr=value]` -- an ATTRIBUTE with no node type, for a global
            // attribute that can sit on several (alignment is on paragraphs and
            // headings alike). Naming a type here would light the button up for
            // a centred paragraph and leave it dark for a centred heading.
            const attribute = /^\[([\w-]+)=([\w-]+)]$/.exec(key);
            if (attribute) {
                if (editor.isActive({ [attribute[1]]: attribute[2] })) return true;
                if ('align' === attribute[1] && attribute[2] === alignFromStyleAt(editor.state)) return true;
                continue;
            }

            const [name, attr] = key.split('.');
            if (attr !== undefined && !Number.isNaN(Number(attr))) {
                if (editor.isActive(name, { level: Number(attr) })) return true;
            } else {
                if (editor.isActive(name)) return true;
            }
        }
        return false;
    }

    translateLabel(key: string): string {
        if (this.translate) return this.translate(key);
        return BUILTIN_LABEL_FALLBACKS[key] ?? key;
    }

    tooltip(node: EditorToolbarNodeManifest): string {
        const label = this.translateLabel(node.label);
        return node.shortcut ? `${label} (${node.shortcut})` : label;
    }

    dispatch(node: EditorToolbarNodeManifest, event?: Event): void {
        const pressed = event?.currentTarget instanceof HTMLElement ? event.currentTarget : null;
        const inMenu = pressed?.closest('.cms-toolbar-row__menu') != null;
        // The menu goes for a tool that opens something of its own, which then hangs from the menu's button.
        if (inMenu && !WORKS_ON_WORDS.test(node.actionType)) {
            const closed = (): void => undefined;
            this.floating.claim(closed);
            this.floating.release(closed);
        }
        this.dispatchAction(node, inMenu ? this.host.nativeElement.querySelector<HTMLElement>(':is(.cms-editor__toolbar, .cms-toolbar-tabs__tools) [data-test="cms-toolbar-row-more"]') : pressed);
    }

    /**
     * Build the action context and route a manifest node through the action
     * bridge. Shared by the toolbar (`dispatch`) and the slash palette
     * (`onSelect`) so a `/`-command is dispatched identically to a click --
     * the palette never owns its own command list. `anchor` positions a
     * handler's popup (grid/table picker); the slash path passes null, which
     * those handlers treat as "centre on the viewport".
     */
    private dispatchAction(node: EditorToolbarNodeManifest, anchor: HTMLElement | null): void {
        const editor = this.tiptap;
        if (!editor && node.actionType !== 'editor.toggleSourceMode') return;
        const ctx: EditorActionContext = {
            editor:           editor!,
            profile:          this.profile(),
            allowedWidgets:   this.allowedWidgets(),
            injector:         this.injector,
            toggleSourceMode: () => this.toggleSourceMode(),
            getContent:       () => this.content(),
            setContent:       (html) => this.content.set(html),
            anchor,
            ofAFile:          this.preserveDocumentFormatting(),
            textWidthPx:      this.textWidthPx(),
        };
        void this.actions.dispatch(node.actionType, node.actionParams, ctx);
    }

    /**
     * The active profile's slash-insert palette: its slashable contributors,
     * labels resolved. Read live by the slash extension so a profile swap is
     * reflected without re-instantiating it.
     */
    private slashItems(): ReadonlyArray<SlashCommandItem> {
        const contributors = this.profileSlice()?.contributors ?? [];
        return buildSlashItems(contributors, (key) => this.translateLabel(key));
    }

    onSourceInput(text: string): void {
        if (this.readOnly()) return;
        this.content.set(text);
    }

    protected toggleSourceMode(): void {
        if (this.sourceMode()) {
            // Source -> Visual: re-mount Tiptap with the (possibly edited)
            // storage content. mount() already pipes content through
            // adapter.toEditor(), so dtmpl tags re-hydrate into widget nodes.
            // setTimeout(0) defers past the next change-detection cycle so the
            // template's #editorMount @if branch is in the DOM and ViewChild
            // resolves before mount() reads it.
            this.sourceMode.set(false);
            setTimeout(() => void this.mount(), 0);
        } else {
            // Visual -> Source: capture editor HTML, run it back through the
            // adapter's toStorage() so the textarea displays the storage form
            // (e.g. `{widget:link:page:HEX label="..."}`) rather than the
            // editor's internal `<a data-widget="link">` markers. This keeps
            // the source view symmetric with what's actually persisted on
            // save and what arrives on the next load.
            if (this.tiptap) {
                // A text that is held back is shown as it is stored, never as this editor would write it.
                if (this.lost()?.length === 0) {
                    const html = this.tiptap.getHTML();
                    const adapter = this.contentAdapter();
                    this.content.set(adapter ? adapter.toStorage(html) : html);
                }
                this.tiptap.destroy();
                this.tiptap = undefined;
            }
            this.sourceMode.set(true);
        }
    }

    /** Counts the mounts: a text that comes from the adapter late is not put over a newer one. */
    private round = 0;

    private async mount(): Promise<void> {
        if (this.sourceMode()) return;
        const host = this.editorMountRef?.nativeElement;
        if (!host) return;

        // Tear down any previous instance before re-mount (manifest swap, profile swap).
        // Its text and what was found out about it go with it: until the new one stands there is no editor, and nothing
        // to write into the source. A later round makes this one stop.
        const round = ++this.round;
        this.tiptap?.destroy();
        this.tiptap = undefined;
        this.lost.set([]);
        host.innerHTML = '';

        const slice = this.profileSlice();
        const nodes = slice?.contributors ?? [];

        // Collect every Tiptap unit declared by every active contributor;
        // dedupe by extension name so two contributors needing the same
        // unit don't double-register. Foundation units are always present --
        // Tiptap requires document/paragraph/text/history and the editor
        // needs hardBreak to honor Shift+Enter (soft line break inside the
        // current block). The backend manifest doesn't enumerate them as
        // toolbar extensions.
        // `gapcursor` is foundation too, and its absence was a reported dead end
        //: a table inserted with nothing before or after it CANNOT be
        // escaped, because there is no text position on either side of it to put
        // a caret in. ProseMirror draws one there only if this plugin is loaded.
        // Not tied to the table contributor: the same trap belongs to every
        // isolating block the editor ships -- a grid layout, a page break, a
        // code block -- and any of them can be the first or last node.
        const names = new Set<string>(['document', 'paragraph', 'text', 'history', 'hardBreak', 'gapcursor']);
        for (const n of nodes) for (const e of n.extensions) names.add(e);
        const tiptapUnits = this.extensions.resolve(Array.from(names));

        // Whether the text may not be written: before it is compared, and while it is held back.
        let proven = false;
        const closed = (): boolean => !proven || untracked(() => this.heldBack()) !== null;

 // Editor-wide UX extensions -- the `/`-command palette, the
        // drag-to-reorder gutter handle, and Word/Docs paste cleanup. Built here
        // rather than via the name registry because the slash palette needs
        // per-instance closures: the active profile's slashable entries and the
        // same action bridge a toolbar click uses, keeping the palette fully
        // manifest-driven. The slash menu offers commands only when the profile
        // actually has slashable contributors (`slashItems()` is empty
        // otherwise -> the trigger never opens).
        const uxUnits = [
            createHeldText(() => closed()),
            createSlashMenu({
                items:    () => this.slashItems(),
                onSelect: (node) => this.dispatchAction(node, null),
                injector: this.injector,
            }),
            createDragHandle(),
            createPasteCleanup(),
            createPagination(),
            // Always on, never profile-gated: an unregistered mark is not
            // inert, ProseMirror STRIPS what it cannot model, so a document
            // with fonts opened under a narrower profile would lose them
            // silently and save that way. The toolbar controls are gated
            // instead -- see the mark's own note.
            CoolmsTextStyle,
            // The same rule, applied to the three things a stored DOCUMENT
            // carries and page content must not. Switched on by the
            // surface that edits documents; see `preserveDocumentFormatting`
            // for why this one is not simply always on too.
            ...(this.preserveDocumentFormatting()
                ? [
                    Underline, DocumentImageNode, FootnoteReferenceNode, PageFieldNode,
                    createNoteNumbers(() => untracked(() => this.noteNumbering()), marks => this.noteMarks.emit(marks)),
                    // A pasted picture comes in as the file can hold it, or not at all.
                    createPictureIntake({
                        tallest: () => this.tallestPicture(),
                        leftOut: (count) => this.picturesLeftOut.emit(count),
                        request: (address) => this.storedPicture(address),
                    }),
                    SectionBreakNode, CmsTextAlignExtension,
                    // A paragraph's own style, spacing and indent from the file, kept and written back.
                    CmsParagraphFormatExtension.configure({ styles: () => untracked(this.stylesById) }),
                    // What the file says that the editor has no field for, by the server's id for it.
                    CmsKeptFormat, CmsKeptRunFormat,
                    // What a run shows where it sets nothing, as the server resolved it.
                    InheritedRunValuesExtension,
                    // What the editor cannot edit, kept as it came: a locked chip, never lost.
                    KeptFragmentNode, KeptFragmentInlineNode, KeptFragmentGuard,
                ]
                : []),
        ];

        const adapter = this.contentAdapter();
        // Defense-in-depth: when the adapter implements stripDisallowedWidgets
        // (DtmplContentAdapter does), apply it before toEditor so the editor
        // never sees content the active profile would reject. Backend remains
        // authoritative on save; this just prevents a stale paste from
        // surfacing in the UI when the field's profile has been narrowed.
        const stored = this.content();
        const cleaned = adapter?.stripDisallowedWidgets
            ? adapter.stripDisallowedWidgets(stored, this.allowedWidgets())
            : stored;
        const initialContent = adapter
            ? await adapter.toEditor(cleaned)
            : cleaned;
        if (round !== this.round || untracked(() => this.sourceMode())) return;

        // Closed until the text is proven, and as long as it is held back: a fault on the way leaves it closed.
        const compares = untracked(() => this.holdsBackLosses()) ?? adapter !== null;
        if (!compares) this.lost.set([]);
        proven = !compares;

        const typing = untracked(() => this.typingRules());
        this.tiptap = new Editor({
            element:    host,
            // Profile units first, then the always-on ones, one unit per name
            // with the first of a name kept: a unit the profile configured is
            // never replaced by an always-on default of the same name.
            extensions: uniqueByName([...(compares ? tiptapUnits.map(linkAsRead) : tiptapUnits), ...uxUnits, ...(typing === null ? [] : [typing])]),
            enableInputRules: typing === null || [typing.name],
            content:    initialContent,
            // A document's spaces are its own: several in a row, one at the end. A page is read as HTML reads it.
            parseOptions: { preserveWhitespace: this.preserveDocumentFormatting() },
            editable:   proven && !untracked(() => this.fixed()),
            onUpdate:   ({ editor }: { editor: Editor }) => {
                if (closed()) return;
                const html = editor.getHTML();
                const stored = adapter ? adapter.toStorage(html) : html;
                // Recorded BEFORE the write, so the effect the write wakes sees
                // it already claimed.
                this.selfEmitted = stored;
                this.content.set(stored);
                this.stateTick.update((t: number) => t + 1);
                // Typing changes where the breaks fall, so the paper behind the
                // text has to follow. After the DOM settles, or the
                // measurement reads the layout the keystroke just invalidated.
                this.schedulePaginate();
            },
            onSelectionUpdate: () => this.stateTick.update((t: number) => t + 1),
        });

        // Before anybody can write: what this editor makes of the text is held against the text itself.
        if (compares) {
            try {
                const html = this.tiptap.getHTML();
                this.lost.set(leftOut(stored, adapter ? adapter.toStorage(html) : html));
            } catch (fault) {
                this.lost.set(null);
                console.error('The editor could not compare a text with what it would write.', fault);
            }
            proven = true;
        }
        this.tiptap.setEditable(!untracked(() => this.fixed()), false);

        // A picture that says no size has its room only once it has come: then the pages are laid again. One that says it has it already.
        this.tiptap.view.dom.addEventListener('load', ({ target }) => {
            if (target instanceof HTMLImageElement && target.style.height === '') this.schedulePaginate();
        }, true);

        // Bump once on mount. `tiptap` is a plain field, so nothing that reads
        // it is reactive until the tick moves -- without this the page counter
        // reads "1 / 1" on a freshly opened multi-page document and only
        // corrects itself after the first keystroke.
        this.stateTick.update((t: number) => t + 1);

        // Re-fit: source mode replaces the mount element, so the ViewChild the
        // fit reads is a different node than the one it last measured.
        this.layOut();

        // Detach prior chip-click listener (re-mount path) so we don't stack
        // duplicate handlers across content reloads.
        if (this.formFieldEditListener) {
            host.removeEventListener(FORM_FIELD_EDIT_EVENT, this.formFieldEditListener);
        }
        // Re-dispatch FormFieldNodeView's `cms-form-field-edit` event through
        // EditorActionRegistry. The NodeView has no DI access to build a
        // proper EditorActionContext; the host owns that responsibility.
        this.formFieldEditListener = (event: Event) => {
            const ce = event as CustomEvent<FormFieldEditEventDetail>;
            const editor = this.tiptap;
            // A window whose answer the text cannot take is not opened.
            if (!editor || closed()) return;
            const ctx: EditorActionContext = {
                editor,
                profile:          this.profile(),
                allowedWidgets:   this.allowedWidgets(),
                injector:         this.injector,
                toggleSourceMode: () => this.toggleSourceMode(),
                getContent:       () => this.content(),
                setContent:       (html) => this.content.set(html),
            };
            void this.actions.dispatch('formField.upsert', { attrs: ce.detail.attrs }, ctx);
        };
        host.addEventListener(FORM_FIELD_EDIT_EVENT, this.formFieldEditListener);

        if (this.keptRemoveListener) {
            host.removeEventListener(KEPT_REMOVE_EVENT, this.keptRemoveListener);
        }
        this.keptRemoveListener = (event: Event) => {
            this.keptRemoveRequested.emit((event as CustomEvent<KeptRemoveRequest>).detail);
        };
        host.addEventListener(KEPT_REMOVE_EVENT, this.keptRemoveListener);
    }
}

/**
 * Built-in fallback labels used when the host app provides no translator.
 * Keeps the smoke-test toolbar readable without dragging in @ngx-translate.
 * Bridges with real i18n override via `EDITOR_TRANSLATE` provider.
 */
const BUILTIN_LABEL_FALLBACKS: Readonly<Record<string, string>> = {
    'editor.toolbar.format.bold':         'Bold',
    'editor.toolbar.format.italic':       'Italic',
    'editor.toolbar.format.underline':    'Underline',
    'editor.toolbar.format.link':         'Link',
    'editor.toolbar.format.strike':       'Strikethrough',
    'editor.toolbar.format.superscript':  'Superscript',
    'editor.toolbar.format.indentIncrease': 'Increase indent',
    'editor.toolbar.format.indentDecrease': 'Decrease indent',
    'editor.toolbar.format.lineSpacing1':   'Single',
    'editor.toolbar.format.lineSpacing115': '1.15',
    'editor.toolbar.format.lineSpacing15':  '1.5',
    'editor.toolbar.format.lineSpacing2':   'Double',
    'editor.toolbar.format.subscript':    'Subscript',
    'editor.toolbar.format.math':         'Insert math',
    'editor.toolbar.format.alignLeft':    'Align left',
    'editor.toolbar.format.alignCenter':  'Align centre',
    'editor.toolbar.format.alignRight':   'Align right',
    'editor.toolbar.format.alignJustify': 'Justify',
    'editor.toolbar.block.h1':            'Heading 1',
    'editor.toolbar.block.h2':            'Heading 2',
    'editor.toolbar.block.h3':            'Heading 3',
    'editor.toolbar.block.bulletList':    'Bullet list',
    'editor.toolbar.block.orderedList':   'Ordered list',
    'editor.toolbar.block.blockquote':    'Blockquote',
    'editor.toolbar.block.codeBlock':     'Code block',
    'editor.toolbar.block.codeTabs':      'Code tabs',
    'editor.toolbar.block.calloutNote':   'Note',
    'editor.toolbar.block.calloutWarning': 'Warning',
    'editor.toolbar.block.calloutTip':    'Tip',
    'editor.toolbar.block.calloutType':   'Callout type',
    'editor.toolbar.block.gridLayout':    'Insert grid',
    'editor.toolbar.block.table':         'Insert table',
    'editor.toolbar.block.embed':         'Embed',
    'editor.toolbar.block.form':          'Insert form',
    'editor.toolbar.block.document':      'Insert document',
    'editor.toolbar.block.imagemap':      'Insert image map',
    'editor.toolbar.block.pageBreak':     'Page break',
    'editor.toolbar.block.footnote':      'Insert footnote',
    'editor.toolbar.format.code':         'Inline code',
    'editor.toolbar.insert.formField':    'Insert form field',
    'editor.toolbar.insert.media':        'Insert media',
    'editor.toolbar.insert.media-gallery': 'Insert gallery',
    'editor.toolbar.meta.source':         'Source / HTML',
    'editor.toolbar.meta.importMarkdown': 'Import Markdown',
};
