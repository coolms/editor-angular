/**
 * Runs `measure` with the page as it is laid out, whatever zoom it is shown at.
 *
 * The page is laid out once, at full size, and its zoom only draws it larger or
 * smaller (a `transform`): the browser breaks no line anew for it. But what
 * getBoundingClientRect() reports is the box that is drawn. With the transform off
 * for a synchronous measure it is the box of the layout; no frame is painted in
 * between, and nothing is laid out again for it.
 */
export function atFullSize<T>(surface: HTMLElement, measure: () => T): T {
    const inline = surface.style.getPropertyValue('transform');
    surface.style.setProperty('transform', 'none');
    try {
        return measure();
    } finally {
        if ('' === inline) surface.style.removeProperty('transform');
        else surface.style.setProperty('transform', inline);
    }
}
