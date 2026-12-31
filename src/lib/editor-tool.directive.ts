import { Directive, inject, input, TemplateRef } from '@angular/core';

/**
 * A tool the editor's owner puts on one of the tabs over a document, as the paper of a file on Layout:
 *
 *     <coolms-editor ...>
 *         <ng-template cmsEditorTool="layout"><select class="cms-tool-field" ...></select></ng-template>
 *     </coolms-editor>
 *
 * It stands after the editor's own tools there. Layout is there only when its owner puts something on it.
 */
@Directive({ selector: 'ng-template[cmsEditorTool]', standalone: true })
export class CmsEditorToolDirective {
    readonly tab = input.required<'insert' | 'layout' | 'view'>({ alias: 'cmsEditorTool' });
    readonly template = inject<TemplateRef<unknown>>(TemplateRef);
}
