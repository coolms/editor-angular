import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import type { FontCatalogue } from '@coolms/document-engine';
import type { Editor } from '@tiptap/core';

import { CoolmsEditorComponent } from '../editor.component';
import { EDITOR_MANIFEST_PROVIDER, type EditorToolbarNodeManifest } from '../editor.types';
import { provideCoolmsEditor } from '../providers/provide-coolms-editor';
import { loadPaginationEngine } from './engine';
import { atFullSize } from './measure-at-full-size';
import { pageInView } from './page-in-view';
import type { PlaceInText } from './place-in-text';
import { paginationKey } from './pagination-extension';

/**
 * A page is laid out once, at full size, and its zoom draws the finished page larger or smaller. Laid out at the zoom it
 * was shown at, a document had other rows at other zooms: 13 pages at 50% and 75% and 12 at every other. These run in a
 * real browser.
 */
describe('atFullSize', () => {
    let surface: HTMLElement;
    let row: HTMLElement;

    beforeEach(() => {
        surface = document.createElement('div');
        surface.style.cssText = 'transform: scale(var(--test-zoom, 1)); transform-origin: 0 0; width: 400px; font: 15px/1.3 sans-serif';
        row = document.createElement('p');
        row.style.margin = '0';
        row.textContent = 'Butter softened with sugar and a pinch of salt, then the eggs one at a time, '.repeat(6);
        surface.appendChild(row);
        document.body.appendChild(surface);
    });
    afterEach(() => surface.remove());

    const height = (): number => row.getBoundingClientRect().height;

    it('measures what 100% measures, at every zoom, and puts the zoom back', () => {
        const full = height();
        const inline = surface.style.transform;
        for (const zoom of [0.32, 0.5, 1.9]) {
            surface.style.setProperty('--test-zoom', String(zoom));
            expect(height(), `drawn at ${zoom}`).toBeCloseTo(full * zoom, 1);
            expect(atFullSize(surface, height), `measured at ${zoom}`).toBe(full);
            expect(surface.style.transform, 'its own value, back').toBe(inline);
            expect(height(), 'and drawn as before').toBeCloseTo(full * zoom, 1);
        }
    });

    it('leaves nothing behind where the zoom comes from a stylesheet, also when the measure throws', () => {
        surface.style.removeProperty('transform');
        atFullSize(surface, height);
        expect(() => atFullSize(surface, () => { throw new Error('no'); })).toThrow('no');
        expect(surface.style.transform).toBe('');
    });
});

describe('pageInView', () => {
    /** Six pages of 1000 with 20 between them, under 30 of desk, in a room of 700. */
    const at = (scrolledPx: number, zoom = 1, count = 6): number => pageInView({
        count, firstPx: 30, pagePx: 1000 * zoom, pitchPx: 1020 * zoom, scrolledPx, roomPx: 700, allPx: 60 + (count * 1020 - 20) * zoom,
    });

    it('is the page most is seen of', () => {
        expect([0, 650, 720, 1050, 4100].map((scrolled) => at(scrolled))).toEqual([1, 1, 2, 2, 5]);
    });

    it('is the first of those seen whole, and the last one at the very end', () => {
        expect(at(0, 0.25)).toBe(1);
        expect(at(60 + 6100 * 0.25 - 700, 0.25)).toBe(6);
        expect(at(60 + 6100 - 700)).toBe(6);
    });

    it('is the first where there is nothing to scroll', () => {
        expect(at(0, 0.1)).toBe(1);
        expect(at(0, 1, 1)).toBe(1);
        expect(at(0, 1, 0)).toBe(1);
    });
});

describe('a document of several pages', () => {
    const TABLE: EditorToolbarNodeManifest = {
        id: 'block:table', group: 'block', priority: 60, icon: 'table', label: 'Table', actionType: 'tiptap.insertTable',
        actionParams: {}, extensions: ['table', 'tableRow', 'tableHeader', 'tableCell'], stateKeys: [],
    };
    /** Every letter half as wide as it is high: what it is does not matter here, only that the layout has a font to count with. */
    const FONT = {
        naturalLineHeight: (px: number) => px * 1.25, ascent: (px: number) => px, descent: (px: number) => px * 0.25,
        measureAdvance: (text: string, size: number) => ({ widthPt: text.length * size / 2, units: 0, unkernedUnits: 0, kerningUnits: 0, missingGlyphs: 0 }),
        measureUnkerned: (text: string, size: number) => text.length * size / 2,
    };
    const FONTS = { knows: () => true, defaultFamily: 'Test', defaultSizePt: 11, resolve: () => ({ font: FONT, family: 'Test', substitutedFor: null }) };
    const LINES = ['top', 'right', 'bottom', 'left'].map((side) => `${side}:4:000000:single`).join(' ');
    const CELL = (text: string): string => `<td colwidth="180" data-lines="${LINES}"><p data-shown-spacing="before:0 after:0 line:259:auto">${text}</p></td>`;
    const DOC = Array.from({ length: 9 }, (_, i) => `<p>Heading ${i + 1}</p><table data-border-eighths="4"><tbody>`
        + Array.from({ length: 12 }, (_row, n) => `<tr>${CELL(`Row ${n + 1} of ${i + 1}`)}${CELL(String(n * 37))}</tr>`).join('') + '</tbody></table>').join('')
        + '<p>The end</p>';

    let frame: HTMLElement;
    let fixture: ComponentFixture<CoolmsEditorComponent>;
    let passes: number;

    beforeAll(async () => { await loadPaginationEngine(); });
    beforeEach(async () => {
        frame = document.createElement('div');
        frame.style.cssText = 'position:fixed;left:0;top:0;display:flex;flex-direction:column;width:1000px;height:640px';
        document.body.appendChild(frame);
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(), provideHttpClientTesting(), provideCoolmsEditor(),
                { provide: EDITOR_MANIFEST_PROVIDER, useValue: { getProfile: () => ({ contributors: [TABLE], allowedWidgets: [] }) } },
            ],
        });
        await open();
        passes = 0;
        editor().on('transaction', ({ transaction }) => { if (transaction.getMeta(paginationKey) !== undefined) passes += 1; });
    });
    afterEach(() => { fixture.destroy(); frame.remove(); });

    /** `ofAFile`: as the editor of a Word file, which has what a stored document carries and other text does not. */
    async function open(ofAFile = false, text = DOC): Promise<void> {
        fixture = TestBed.createComponent(CoolmsEditorComponent);
        (fixture.componentInstance as unknown as { documentFonts: FontCatalogue }).documentFonts = FONTS as unknown as FontCatalogue;
        // As its host does: the editor has a height of its own, and its desk scrolls in it.
        (fixture.nativeElement as HTMLElement).style.cssText = 'display: flex; flex-direction: column; flex: 1; min-height: 0';
        frame.appendChild(fixture.nativeElement as HTMLElement);
        fixture.componentRef.setInput('profile', 'document');
        fixture.componentRef.setInput('pageGeometry', { width: '210mm', height: '297mm' });
        fixture.componentRef.setInput('preserveDocumentFormatting', ofAFile);
        fixture.componentInstance.content.set(text);
        fixture.detectChanges();
        await settle();
    }

    const settle = async (): Promise<void> => {
        for (let i = 0; i < 4; i++) {
            await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
            fixture.detectChanges();
        }
    };
    const editor = (): Editor => (fixture.componentInstance as unknown as { tiptap: Editor }).tiptap;
    const within = (selector: string): HTMLElement[] => [...frame.querySelectorAll<HTMLElement>(selector)];
    const page = (): HTMLElement => within('.ProseMirror')[0];
    const desk = (): HTMLElement => within('.cms-editor__scroll')[0];
    const scale = (): number => new DOMMatrix(getComputedStyle(page()).transform).a;
    const says = (): string => within('.cms-editor__pager-label')[0].textContent!.trim();
    const sheets = (): DOMRect[] => within('.cms-editor__sheet').map((sheet) => sheet.getBoundingClientRect());
    /** "Fit", or a percentage of the list. */
    const show = async (zoom: 'fit' | number): Promise<void> => {
        const component = fixture.componentInstance as unknown as { applyZoom(zoom: number): void; resetZoom(): void };
        if (zoom === 'fit') component.resetZoom(); else component.applyZoom(zoom);
        await settle();
    };
    /** Where every heading, row and sheet is on the paper, in its own pixels, from the page's corner. */
    const places = (): number[][] => {
        const by = scale(), corner = page().getBoundingClientRect();
        return within('.ProseMirror p, .ProseMirror tr, .cms-editor__sheet').map((one) => {
            const box = one.getBoundingClientRect();
            return [(box.left - corner.left) / by, (box.top - corner.top) / by, box.width / by, box.height / by];
        });
    };
    const apart = (a: number[][], b: number[][]): number => Math.max(...a.flatMap((box, i) => box.map((n, k) => Math.abs(n - b[i][k]))));

    it('stands the same as it opens at Fit, at 100%, at 190% and at a half, and no zoom lays it out again', async () => {
        const opened = places();
        expect(scale(), 'the subject: Fit is another size').toBeGreaterThan(1.1);
        expect(sheets().length, 'and there are pages to break').toBeGreaterThan(2);
        for (const zoom of [1, 1.9, 0.5, 'fit'] as const) {
            await show(zoom);
            if (zoom !== 'fit') expect(scale()).toBeCloseTo(zoom, 2);
            expect(apart(places(), opened), `at ${zoom}`).toBeLessThan(0.05);
        }
        expect(passes, 'not laid out for a zoom').toBe(0);

        // The control: laid out at the zoom, as the browser does by its own `zoom`, the same page stands elsewhere.
        page().style.transform = 'none';
        page().style.zoom = '0.5';
        const byBrowser = within('.ProseMirror tr').map((row) => row.getBoundingClientRect().height / 0.5);
        page().style.zoom = '1';
        const byUs = within('.ProseMirror tr').map((row) => row.getBoundingClientRect().height);
        expect(Math.max(...byBrowser.map((height, i) => Math.abs(height - byUs[i]))), 'the control').toBeGreaterThan(0.2);
    });

    it('begins every page at its top margin in the very frame it is laid out in', () => {
        const component = fixture.componentInstance as unknown as { repaginate(): void };
        editor().commands.insertContentAt(0, '<p>A line more</p><p>And one</p>');
        component.repaginate();
        const by = scale(), papers = sheets();
        const firsts = within('.ProseMirror .cms-page-gap').map((gap) => {
            const last = gap.matches('tr') ? gap : gap.closest('.ProseMirror > *')!;
            return last.getBoundingClientRect().bottom;
        });
        expect(firsts.length).toBe(papers.length - 1);
        firsts.forEach((bottom, i) => expect(Math.abs((bottom - papers[i + 1].top) / by - 20 / 25.4 * 96), `page ${i + 2}`).toBeLessThan(1));
    });

    describe('with a picture in its text', () => {
        const CLOSE = 'data-shown-spacing="before:0 after:0"';
        const lines = (count: number): string => Array.from({ length: count }, (_, i) => `<p ${CLOSE}>Line ${i + 1}</p>`).join('');
        /** As wide and high as this in pixels, in one colour. */
        const picture = (width: number, height: number): string => {
            const canvas = Object.assign(document.createElement('canvas'), { width, height });
            canvas.getContext('2d')!.fillRect(0, 0, width, height);
            return canvas.toDataURL();
        };
        const file = async (html: string): Promise<void> => {
            fixture.destroy();
            await open(true, html);
            for (let i = 0; i < 20 && within('.ProseMirror .cms-picture img').some((one) => !(one as HTMLImageElement).complete); i++) await settle();
            await settle();
        };
        /** How far, in the page's own pixels, the text of the first page ends above the bottom margin. */
        const spare = (): number => {
            const gap = within('.ProseMirror .cms-page-gap')[0].getBoundingClientRect();
            return (sheets()[0].bottom - gap.top) / scale() - 20 / 25.4 * 96;
        };

        it('goes on to the next page where the picture leaves no room, and not past the end of the paper', async () => {
            await file(lines(27));
            expect(sheets().length, 'the subject: without it there is one page').toBe(1);
            await file(`<p ${CLOSE}><img src="${picture(40, 60)}" width="300" height="400"></p>${lines(27)}`);
            expect(sheets().length).toBe(2);
            expect(spare()).toBeGreaterThan(-1);
            expect(spare(), 'and the page is used').toBeLessThan(40);
        });

        it('also when the picture says no size and comes later', async () => {
            await file(`<p ${CLOSE}><img src="${picture(300, 700)}"></p>${lines(20)}`);
            expect(sheets().length).toBe(2);
            expect(spare()).toBeGreaterThan(-1);
        });

        it('makes its own line taller and no other, and stands on the line of the letters', async () => {
            await file(`<p ${CLOSE}>${'word '.repeat(12)}<img src="${picture(40, 60)}" width="75" height="150"> ${'word '.repeat(60)}</p>`);
            const [frameOf] = within('.ProseMirror .cms-picture');
            // As the style sheet of a host does for every image.
            frameOf.querySelector('img')!.style.verticalAlign = 'middle';
            const [paragraph] = within('.ProseMirror p'), own = paragraph.getBoundingClientRect().height / scale();
            const line = Number.parseFloat(getComputedStyle(paragraph).lineHeight);
            expect(line).toBeLessThan(30);
            expect(own, 'the subject: it has lines beside that of the picture').toBeGreaterThan(200 + 2 * line);
            expect(own).toBeLessThan(200 + 7 * line);
            const mark = document.createElement('span');
            mark.style.cssText = 'display: inline-block; width: 1px; height: 1px';
            frameOf.parentElement!.insertBefore(mark, frameOf);
            expect((mark.getBoundingClientRect().bottom - frameOf.getBoundingClientRect().bottom) / scale()).toBeCloseTo(0, 0);
        });
    });

    it('scrolls as far as its last page goes, and the paper lies under the text', async () => {
        for (const zoom of ['fit', 0.5, 1.9] as const) {
            await show(zoom);
            desk().scrollTop = desk().scrollHeight;
            const papers = sheets(), text = page().getBoundingClientRect();
            const below = desk().scrollHeight - desk().scrollTop - (papers.at(-1)!.bottom - desk().getBoundingClientRect().top);
            expect(below, `under the last page at ${zoom}`).toBeCloseTo(32, 0);
            for (const paper of papers) {
                expect(paper.left, `left at ${zoom}`).toBeCloseTo(text.left, 1);
                expect(paper.width, `width at ${zoom}`).toBeCloseTo(text.width, 1);
            }
            expect(papers[0].top).toBeCloseTo(text.top, 1);
            const room = desk().getBoundingClientRect();
            if (zoom !== 1.9) {
                expect(papers[0].left - room.left, `in the middle at ${zoom}`).toBeCloseTo(room.right - papers[0].right, 0);
                expect(desk().scrollWidth, `nothing beside it at ${zoom}`).toBe(desk().clientWidth);
            } else {
                expect(desk().scrollWidth - papers[0].width, 'the desk on both sides').toBeCloseTo(48, 0);
            }
            desk().scrollTop = 0;
        }
    });

    it('scrolls no further for a floating table: the desk ends under the last page at every zoom', async () => {
        const rows = Array.from({ length: 12 }, (_row, n) => `<tr>${CELL(`Beside ${n + 1}`)}</tr>`).join('');
        editor().commands.insertContentAt(editor().state.doc.content.size, `<table data-float="h:margin xspec:right v:text y:0"><tbody>${rows}</tbody></table><p>The text beside it</p>`);
        (fixture.componentInstance as unknown as { repaginate(): void }).repaginate();
        await settle();
        const floating = within('[data-floating]').at(-1);
        expect(floating && getComputedStyle(floating).float, 'the subject').toMatch(/left|right/);
        for (const zoom of [0.4, 0.75, 1, 1.9]) {
            await show(zoom);
            desk().scrollTop = desk().scrollHeight;
            expect(desk().getBoundingClientRect().bottom - sheets().at(-1)!.bottom, `under the last page at ${zoom}`).toBeCloseTo(32, 0);
        }
    });

    it('finds the letter a pointer is over', async () => {
        for (const zoom of [0.5, 1.9]) {
            await show(zoom);
            const cell = within('.ProseMirror td p').find((p) => p.textContent === 'Row 9 of 1')!;
            cell.scrollIntoView({ block: 'center' });
            const range = document.createRange();
            range.setStart(cell.firstChild!, 4);
            range.setEnd(cell.firstChild!, 5);
            const letter = range.getBoundingClientRect();
            const found = editor().view.posAtCoords({ left: letter.left + 1, top: letter.top + letter.height / 2 });
            expect(found?.pos, `at ${zoom}`).toBe(editor().view.posAtDOM(cell.firstChild!, 4));
        }
    });

    it('names the page that is seen, wherever the caret is', async () => {
        const count = sheets().length;
        expect(desk().clientHeight, 'the subject: the desk scrolls').toBeLessThan(640);
        expect(says()).toBe(`Page 1 of ${count}`);
        for (const n of [3, 2]) {
            desk().scrollTop += sheets()[n - 1].top - desk().getBoundingClientRect().top - 20;
            await settle();
            expect(says()).toBe(`Page ${n} of ${count}`);
        }
        desk().scrollTop = desk().scrollHeight;
        await settle();
        expect(says()).toBe(`Page ${count} of ${count}`);
        expect(editor().state.selection.from, 'the caret stays').toBeLessThan(3);
    });

    it('turns a page at a time to the top of the desk, and back from the end', async () => {
        const [back, on] = ['Previous page', 'Next page'].map((title) => within(`[title="${title}"]`)[0] as HTMLButtonElement);
        const count = sheets().length;
        for (const zoom of ['fit', 0.5] as const) {
            await show(zoom);
            for (let n = 2; n <= count; n++) {
                on.click();
                await settle();
                expect(says(), `on, at ${zoom}`).toBe(`Page ${n} of ${count}`);
            }
            expect(on.disabled).toBe(true);
            for (let n = count - 1; n >= 1; n--) {
                back.click();
                await settle();
                expect(says(), `back, at ${zoom}`).toBe(`Page ${n} of ${count}`);
            }
            expect([back.disabled, desk().scrollTop]).toEqual([true, 0]);
        }
        await show('fit');
        on.click();
        await settle();
        const top = sheets()[1].top - desk().getBoundingClientRect().top;
        expect(top >= 0 && top < 32, `its sheet ${top} below the top of the desk`).toBe(true);
        expect(editor().state.selection.from, 'the caret came along').toBeGreaterThan(100);
    });

    it('counts with the zoom the page is drawn at, or the last of many pages would be missed', async () => {
        const component = fixture.componentInstance as unknown as { zoomNow(): number };
        const widths = [1000, 987, 941];
        for (const width of widths) {
            frame.style.width = `${width}px`;
            await settle();
            expect(component.zoomNow(), `at ${width}`).toBeCloseTo(scale(), 6);
        }
        await show(1.23456);
        expect(component.zoomNow(), 'a pinch ends anywhere').toBeCloseTo(scale(), 6);
    });

    it('keeps what stands at the top of the desk there when the zoom changes', async () => {
        const row = within('.ProseMirror td p').find((p) => p.textContent === 'Row 5 of 4')!;
        const top = (): number => row.getBoundingClientRect().top - desk().getBoundingClientRect().top;
        desk().scrollTop += top();
        await settle();
        const before = says();
        for (const zoom of [1.9, 0.75, 'fit'] as const) {
            await show(zoom);
            expect(Math.abs(top()), `at ${zoom}`).toBeLessThan(3);
        }
        expect(says()).toBe(before);
    });

    describe('the place where the person left it', () => {
        let told: PlaceInText[];

        beforeEach(() => {
            told = [];
            fixture.componentInstance.placeChange.subscribe((place) => told.push(place));
        });
        const openAt = async (place: PlaceInText): Promise<void> => {
            fixture.componentRef.setInput('openAt', place);
            await settle();
        };
        const laidOut = async (): Promise<void> => {
            (fixture.componentInstance as unknown as { repaginate(): void }).repaginate();
            await settle();
        };
        const person = (kind = 'wheel'): void => { desk().dispatchEvent(new Event(kind, { bubbles: true })); };
        /** How far the top of a block, a heading or a table, is from the upper edge of the desk, at full size. */
        const fromEdge = (block: number): number => (page().children[block].getBoundingClientRect().top - desk().getBoundingClientRect().top) / scale();

        it('is taken as soon as it is known, kept through every layout, and told to nobody', async () => {
            await openAt({ block: 9, into: 40, left: 0, zoom: 75 });
            const table = (): HTMLElement => within('.ProseMirror table')[4];
            const under = (): number => (desk().getBoundingClientRect().top - table().getBoundingClientRect().top) / scale();
            expect(scale()).toBeCloseTo(0.75, 3);
            expect(under(), 'into the fifth table').toBeCloseTo(40, 0);
            expect(desk().scrollTop).toBeGreaterThan(500);

            // The fonts of the file come, and their lines are higher.
            const before = desk().scrollTop;
            const higher = { ...FONT, naturalLineHeight: (px: number) => px * 1.6, ascent: (px: number) => px * 1.3 };
            (fixture.componentInstance as unknown as { documentFonts: FontCatalogue }).documentFonts
                = { ...FONTS, resolve: () => ({ font: higher, family: 'Test', substitutedFor: null }) } as unknown as FontCatalogue;
            await laidOut();
            expect(under(), 'after a layout').toBeCloseTo(40, 0);
            expect(desk().scrollTop, 'the subject: the place moved on the page').not.toBeCloseTo(before, 0);
            expect(told).toEqual([]);
        });

        it('is told from the first move on, in whole numbers, and is the same at every zoom', async () => {
            desk().scrollTop = 300;
            await settle();
            expect(told, 'before the person has moved').toEqual([]);

            person();
            await show(1);
            desk().scrollTop = 1500;
            await settle();
            const at = told.at(-1)!;
            expect(at.zoom).toBe(100);
            expect(at.block).toBeGreaterThan(1);
            for (const zoom of [0.6, 1.9, 1.125, 'fit'] as const) {
                await show(zoom);
                expect(told.at(-1)!.block, `the block at ${zoom}`).toBe(at.block);
                expect(Math.abs(told.at(-1)!.into! - at.into!), `into it at ${zoom}`).toBeLessThan(4);
            }
            expect(told.at(-1)!.zoom).toBe('fit');
            expect(told.flatMap(({ block, into, left, zoom }) => [block, into, left, zoom === 'fit' ? 0 : zoom]).every(Number.isInteger)).toBe(true);
        });

        it('leads back to where it was told, across as well, on a page wider than the desk', async () => {
            person('keydown');
            await show(1.9);
            desk().scrollTop = 2345;
            desk().scrollLeft = 120;
            await settle();
            const place = told.at(-1)!, was = [desk().scrollTop, desk().scrollLeft];
            (fixture.componentInstance as unknown as { moved: boolean }).moved = false;
            await show('fit');
            desk().scrollTop = 0;
            await openAt(place);
            expect(Math.abs(desk().scrollTop - was[0]), 'down').toBeLessThan(2);
            expect(Math.abs(desk().scrollLeft - was[1]), 'across').toBeLessThan(2);
        });

        it('is not used for somebody who has moved already', async () => {
            person('pointerdown');
            await openAt({ block: 9, into: 40, zoom: 75 });
            await laidOut();
            expect(desk().scrollTop).toBe(0);
            expect(scale(), 'Fit').toBeGreaterThan(1.1);
        });

        it('is used for somebody who pressed something while the pages were not laid out yet', async () => {
            const { canvasReady } = fixture.componentInstance as unknown as { canvasReady: { set(ready: boolean): void } };
            canvasReady.set(false);
            for (const kind of ['pointerdown', 'wheel', 'keydown']) person(kind);
            canvasReady.set(true);
            await openAt({ block: 9, into: 40, zoom: 75 });
            await laidOut();
            expect(scale()).toBeCloseTo(0.75, 3);
            expect(desk().scrollTop).toBeGreaterThan(0);
            expect(told).toEqual([]);
        });

        it('is the last block of a text that has become shorter, and the beginning is the beginning', async () => {
            await openAt({ block: 900, into: 5000 });
            const last = page().children.length - 1;
            expect(page().children[last].textContent).toBe('The end');
            expect(desk().getBoundingClientRect().bottom - desk().getBoundingClientRect().top - fromEdge(last) * scale(), 'seen').toBeGreaterThan(0);
            expect(scale(), 'the zoom stays when none is told').toBeGreaterThan(1.1);
            await openAt({ block: 0, into: 0, zoom: 'fit' });
            expect(desk().scrollTop).toBe(0);
        });
    });

    it('is laid out again on a screen of another ratio, whose lines are other whole pixels', async () => {
        const own = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
        frame.style.width = '980px';
        await settle();
        expect(passes, 'not for another width').toBe(0);
        Object.defineProperty(window, 'devicePixelRatio', { value: 1.25, configurable: true });
        try {
            frame.style.width = '960px';
            await settle();
            expect(passes).toBeGreaterThan(0);
        } finally {
            if (own) Object.defineProperty(window, 'devicePixelRatio', own); else delete (window as { devicePixelRatio?: number }).devicePixelRatio;
        }
    });
});
