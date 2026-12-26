import { cellLinesStyle, drawnLine } from '../extensions/table/table-lines';
import { atFullSize } from './measure-at-full-size';

/**
 * The page is measured at full size, whatever zoom it is shown at.
 *
 * Measured at the zoom it was shown at, the dessert test file came out at 13
 * pages at 50% and 75% and 12 at every other zoom: at half size the browser
 * snaps every line to whole device pixels, and dividing the heights by the zoom
 * took away the scale but kept the rounding. These run in a real browser.
 */
describe('atFullSize', () => {
    let surface: HTMLElement;
    let row: HTMLElement;

    beforeEach(() => {
        surface = document.createElement('div');
        surface.style.cssText = 'zoom: var(--test-zoom, 1); width: 400px; font: 15px/1.3 sans-serif';
        row = document.createElement('p');
        row.style.margin = '0';
        row.textContent = 'Butter softened with sugar and a pinch of salt, then the eggs one at a time, '.repeat(6);
        surface.appendChild(row);
        document.body.appendChild(surface);
    });
    afterEach(() => surface.remove());

    const showAt = (zoom: number): void => surface.style.setProperty('--test-zoom', String(zoom));

    it('measures what 100% measures, at 50% and 75%', () => {
        const full = row.getBoundingClientRect().height;
        for (const zoom of [0.5, 0.75]) {
            showAt(zoom);
            expect(row.getBoundingClientRect().height, `shown at ${zoom}`).toBeLessThan(full);
            expect(atFullSize(surface, zoom, () => row.getBoundingClientRect().height), `measured at ${zoom}`).toBe(full);
        }
    });

    it('measures rows with their lines as 100% does, where the lines follow the zoom of the page', () => {
        const host = document.createElement('div');
        document.body.appendChild(host).appendChild(surface);
        surface.style.zoom = 'var(--cms-page-zoom, 1)';
        // The line of the file is half a point; what is drawn wider than that comes off the space below the row.
        const line = cellLinesStyle('top:4:000000:single right:0 bottom:0 left:0');
        surface.innerHTML = `<div style="${line}; height: 20px; margin-bottom: calc(10px - ${drawnLine(0.5)})"></div>`.repeat(10)
            + '<div style="height: 1px"></div>';
        const height = (): number => surface.getBoundingClientRect().height;
        const full = height();
        // Not at 200%: there a line is as wide as at 100%, and the control would show nothing.
        for (const zoom of [0.32, 0.5, 1.31, 1.673]) {
            host.style.setProperty('--cms-page-zoom', String(zoom));
            // The control: with the zoom alone at 1 the ten rows add up to another height.
            surface.style.zoom = '1';
            expect(Math.abs(height() - full), `the zoom alone, shown at ${zoom}`).toBeGreaterThan(1);
            surface.style.zoom = 'var(--cms-page-zoom, 1)';
            expect(atFullSize(surface, zoom, height), `measured at ${zoom}`).toBeCloseTo(full, 1);
            expect(getComputedStyle(surface).getPropertyValue('--cms-page-zoom').trim(), 'and put back').toBe(String(zoom));
        }
        host.remove();
    });

    it('puts the zoom it was shown at back, and an inline zoom too', () => {
        showAt(0.5);
        atFullSize(surface, 0.5, () => row.getBoundingClientRect().height);
        expect(surface.style.getPropertyValue('zoom'), 'its own inline value, back').toBe('var(--test-zoom, 1)');
        expect(getComputedStyle(surface).zoom).toBe('0.5');

        surface.style.setProperty('zoom', '0.75');
        atFullSize(surface, 0.75, () => 0);
        expect(surface.style.getPropertyValue('zoom')).toBe('0.75');
    });

    it('puts it back when the measure throws', () => {
        showAt(0.5);
        expect(() => atFullSize(surface, 0.5, () => { throw new Error('no'); })).toThrow('no');
        expect(getComputedStyle(surface).zoom).toBe('0.5');
    });

    it('touches nothing at 100%', () => {
        surface.style.setProperty('zoom', '1');
        let seen = '';
        atFullSize(surface, 1, () => { seen = surface.style.getPropertyValue('zoom'); });
        expect(seen).toBe('1');
    });
});
