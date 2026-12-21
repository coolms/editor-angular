import type { FlowItem, PlacedLine } from '@coolms/document-engine';
import { tabWidthsFrom } from './tab-widths';

/** Only what tabWidthsFrom reads of a placed line: its paragraph and its pieces. */
const line = (paragraphIndex: number, pieces: { runIndex: number; text: string; widthPx: number; leader?: string }[]) =>
    ({ paragraphIndex, line: { pieces } }) as unknown as PlacedLine;

describe('tab widths', () => {
    it('finds each tab by its span and the characters of its run already placed, across lines and pages', () => {
        const items = [
            { spans: [{ text: 'ab\tcd', at: 1 }], at: 1 },
            { spans: [{ text: 'x', at: 10 }, { text: 'y\tz\tw', at: 11 }], at: 10 },
        ] as unknown as FlowItem[];
        const pages = [
            { lines: [line(0, [{ runIndex: 0, text: 'ab', widthPx: 14 }, { runIndex: 0, text: '\t', widthPx: 440 }])] },
            {
                lines: [
                    line(0, [{ runIndex: 0, text: 'cd', widthPx: 14 }]),
                    line(1, [
                        { runIndex: 0, text: 'x', widthPx: 7 },
                        { runIndex: 1, text: 'y', widthPx: 7 },
                        { runIndex: 1, text: '\t', widthPx: 30, leader: 'dot' },
                        { runIndex: 1, text: 'z', widthPx: 7 },
                    ]),
                    line(1, [{ runIndex: 1, text: '\t', widthPx: 48 }, { runIndex: 1, text: 'w', widthPx: 7 }]),
                ],
            },
        ];

        expect(tabWidthsFrom(items, pages)).toEqual([
            { pos: 3, widthPx: 440 },
            { pos: 12, widthPx: 30, leader: 'dot' },
            { pos: 14, widthPx: 48 },
        ]);
    });

    it('skips an item that is not a paragraph', () => {
        const items = [{ rows: [], at: 0 }] as unknown as FlowItem[];

        expect(tabWidthsFrom(items, [{ lines: [line(0, [{ runIndex: 0, text: '\t', widthPx: 48 }])] }])).toEqual([]);
    });
});
