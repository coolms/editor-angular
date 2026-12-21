import { defaultTabPx, effectiveTabStops, parseTabTokens } from './tab-stops';

describe('tab stops', () => {
    it('reads the server tokens, signed positions and leaders included', () => {
        expect(parseTabTokens('left:6816 right:9000:dot clear:-120 decimal:3000')).toEqual([
            { kind: 'left', twips: 6816 },
            { kind: 'right', twips: 9000, leader: 'dot' },
            { kind: 'clear', twips: -120 },
            { kind: 'decimal', twips: 3000 },
        ]);
    });

    it('skips a token it does not understand instead of guessing', () => {
        expect(parseTabTokens('start:100 left:abc left:200:sparkle center:400')).toEqual([
            { kind: 'center', twips: 400 },
        ]);
        expect(parseTabTokens(null)).toEqual([]);
        expect(parseTabTokens('')).toEqual([]);
    });

    it('merges a paragraph over its style as Word does: clear removes, own adds or replaces, sorted', () => {
        const style = parseTabTokens('left:1440 center:4320 right:9000');
        const own = parseTabTokens('clear:4320 right:9000:dot left:720');

        expect(effectiveTabStops(style, own)).toEqual([
            { positionPx: 48, align: 'left' },
            { positionPx: 96, align: 'left' },
            { positionPx: 600, align: 'right', leader: 'dot' },
        ]);
    });

    it('keeps a bar stop out of where a tab goes', () => {
        expect(effectiveTabStops([], parseTabTokens('bar:1440 left:2880'))).toEqual([
            { positionPx: 192, align: 'left' },
        ]);
    });

    it('places the dessert heading stop at 6816 twips, 454.4px', () => {
        expect(effectiveTabStops([], parseTabTokens('left:6816'))[0]!.positionPx).toBeCloseTo(454.4, 5);
    });

    it('takes the document default interval, and the half inch of Word when there is none', () => {
        expect(defaultTabPx('708')).toBeCloseTo(47.2, 5);
        expect(defaultTabPx(null)).toBe(48);
        expect(defaultTabPx('nonsense')).toBe(48);
        expect(defaultTabPx('0')).toBe(48);
    });
});
