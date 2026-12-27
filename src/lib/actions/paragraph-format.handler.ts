import type { EditorActionContext, EditorActionHandler } from '../editor.types';

/** A style id as a save takes it: any characters a file can hold but control ones, as many as Word lets a name have. */
const STYLE_ID = /^[^\p{Cc}\uFFFE\uFFFF]{1,253}$/u;

/** Line spacings the toolbar offers, in 240ths of a line: single, 1.15, one and a half, double. */
const LINE_SPACINGS = [240, 276, 360, 480];

/**
 * Handles `paragraph.format`: `{ indent: 1 | -1 }` moves the paragraphs in or out by one step, `{ lineSpacing: 240 }`
 * sets their line spacing (null clears it), `{ style: '<id>' }` gives them one of the file's paragraph styles (null
 * clears it). Focus first: a toolbar click moves focus to the button, and a command without the selection lands nowhere.
 */
export class ParagraphFormatHandler implements EditorActionHandler {
    execute(params: Readonly<Record<string, unknown>>, ctx: EditorActionContext): void {
        const chain = ctx.editor.chain().focus() as unknown as Record<string, (value: unknown) => { run: () => boolean }>;
        const call = (name: string, value: unknown): void => {
            const command = chain[name];
            if (typeof command !== 'function') {
                console.warn(`[coolms-editor] paragraph.format: ${name} is not loaded (the editor does not edit a document here)`);
                return;
            }
            command.call(chain, value).run();
        };
        const indent = params['indent'];
        if (indent === 1 || indent === -1) return call('indentParagraph', indent);
        if ('lineSpacing' in params) {
            const line = params['lineSpacing'];
            if (line === null || (typeof line === 'number' && LINE_SPACINGS.includes(line))) call('setLineSpacing', line);
            return;
        }
        if ('style' in params) {
            const style = params['style'];
            if (style === null || (typeof style === 'string' && STYLE_ID.test(style))) call('setParagraphStyle', style);
        }
    }
}
