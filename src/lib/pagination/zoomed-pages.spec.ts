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
