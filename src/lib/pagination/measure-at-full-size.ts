/**
 * Runs `measure` with the page at full size, whatever zoom it is shown at.
 *
 * At 50% the browser lays text out at half size, where widths and line heights
 * snap to whole device pixels: a cell can wrap onto another line, and every row
 * rounds. Dividing those heights by the zoom takes away the scale but keeps the
 * rounding, so the pages broke in other places at other zooms (the dessert test
 * file: 13 pages at 50% and 75%, 12 at every other zoom). With the zoom at 1 for
 * a synchronous measure (no frame is painted in between), every zoom measures
 * what 100% does, and the zoom it was shown at is put back after.
 *
 * The lines of a table are drawn in whole pixels of the screen, and what they take
 * is given back by a width worked out from `--cms-page-zoom`: that is 1 for the
 * measure too, or a row counts the line of one zoom and the return of another.
 */
const ZOOMED = ['zoom', '--cms-page-zoom'] as const;

export function atFullSize<T>(surface: HTMLElement, shownZoom: number, measure: () => T): T {
    if (1 === shownZoom) return measure();

    const inline = ZOOMED.map((name) => surface.style.getPropertyValue(name));
    for (const name of ZOOMED) surface.style.setProperty(name, '1');
    try {
        return measure();
    } finally {
        for (const [i, name] of ZOOMED.entries()) {
            if ('' === inline[i]) surface.style.removeProperty(name);
            else surface.style.setProperty(name, inline[i]);
        }
    }
}
