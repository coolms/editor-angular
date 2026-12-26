/** A cell's four lines as its document draws them: `top:4:000000:single right:0 bottom:4:auto:single left:0`. */
export const CELL_LINES_ATTRIBUTE = 'data-lines';

const SIDES = ['top', 'right', 'bottom', 'left'] as const;

/** The kinds CSS draws too; every other one is drawn as a plain line. */
const KINDS: Readonly<Record<string, string>> = {
    dashed: 'dashed', dashSmallGap: 'dashed', dotted: 'dotted', double: 'double',
};

/** The widths of a cell's four lines in eighths of a point, or null where the value does not state all four. */
export function cellLineEighths(value: string): Record<typeof SIDES[number], number> | null {
    if (cellLinesStyle(value) === null) return null;
    const [top, right, bottom, left] = value.trim().split(/\s+/).map((part) => Number(part.split(':')[1]));
    return { top, right, bottom, left };
}

/**
 * The style that draws a cell's lines, or null where the value does not state all four. A side without a line says
 * `none`, which gives way to the neighbour's line where two cells share a border. Widths are in eighths of a point.
 */
export function cellLinesStyle(value: string): string | null {
    const parts = value.trim().split(/\s+/);
    if (parts.length !== SIDES.length) return null;
    const drawn: string[] = [];
    for (const [i, side] of SIDES.entries()) {
        const match = /^(top|right|bottom|left):(\d{1,3})(?::([0-9A-Fa-f]{6}|auto):([A-Za-z]+))?$/.exec(parts[i]);
        if (match?.[1] !== side) return null;
        const eighths = Number(match[2]);
        if (eighths > 0 && match[3] === undefined) return null;
        drawn.push(eighths === 0
            ? `border-${side}: none`
            : `border-${side}: max(1px, ${eighths / 8}pt) ${KINDS[match[4]] ?? 'solid'} ${match[3].toLowerCase() === 'auto' ? 'black' : '#' + match[3]}`);
    }
    return drawn.join('; ');
}

/** The attribute that holds the lines while a document is open; it is for drawing alone, so it is never written back. */
export const cellLinesAttribute = () => ({
    lines: {
        default: null as string | null,
        parseHTML: (element: HTMLElement): string | null => element.getAttribute(CELL_LINES_ATTRIBUTE),
        renderHTML: (): Record<string, string> => ({}),
    },
});
