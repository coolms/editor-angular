import type { TabAlign, TabLeader, TabStop } from '@coolms/document-engine';

/**
 * A paragraph's tab stops, as the server writes them in `data-tabs` and in a paragraph style's `tabs`:
 * space-separated `kind:pos[:leader]`, the position in twips, signed.
 *
 * `clear` is not a stop: it removes the style's stop at that position, which is how a paragraph in Word drops one
 * of its style's stops without restating the rest.
 */
export interface TabToken {
    readonly kind: TabAlign | 'bar' | 'clear';
    readonly twips: number;
    readonly leader?: TabLeader;
}

const KINDS = new Set(['left', 'center', 'right', 'decimal', 'bar', 'clear']);
const LEADERS = new Set(['dot', 'hyphen', 'underscore', 'heavy', 'middleDot']);
const TOKEN = /^([a-z]+):(-?\d{1,5})(?::([a-zA-Z]+))?$/;

/** 1440 twips to the inch, 96px to the inch. */
const TWIPS_PER_PX = 15;

/** Word's default tab interval when the document states none: half an inch. */
export const WORD_DEFAULT_TAB_TWIPS = 720;

/** Reads `data-tabs` text; a token it does not understand is skipped, never guessed. */
export function parseTabTokens(text: string | null | undefined): TabToken[] {
    const tokens: TabToken[] = [];
    for (const part of (text ?? '').trim().split(/\s+/)) {
        const match = TOKEN.exec(part);
        if (null === match || !KINDS.has(match[1]!)) {
            continue;
        }
        const leader = match[3];
        if (undefined !== leader && !LEADERS.has(leader)) {
            continue;
        }
        tokens.push({
            kind: match[1] as TabToken['kind'],
            twips: Number(match[2]),
            ...(undefined === leader ? {} : { leader: leader as TabLeader }),
        });
    }

    return tokens;
}

/**
 * The stops a paragraph lays out with, merged as Word merges them: the style's first; a paragraph's `clear` removes
 * the style's stop at its position; a paragraph's own stop adds one or replaces the one at its position. Sorted.
 *
 * A bar stop draws a rule and moves no text, so it is not a place a tab goes to.
 */
export function effectiveTabStops(style: readonly TabToken[], own: readonly TabToken[]): TabStop[] {
    const at = new Map<number, TabToken>();
    for (const token of style) {
        if ('clear' !== token.kind) {
            at.set(token.twips, token);
        }
    }
    for (const token of own) {
        if ('clear' === token.kind) {
            at.delete(token.twips);
        } else {
            at.set(token.twips, token);
        }
    }

    return [...at.values()]
        .filter((token): token is TabToken & { kind: TabAlign } => 'bar' !== token.kind && 'clear' !== token.kind)
        .sort((a, b) => a.twips - b.twips)
        .map((token) => ({
            positionPx: token.twips / TWIPS_PER_PX,
            align: token.kind,
            ...(undefined === token.leader ? {} : { leader: token.leader }),
        }));
}

/** The document's default interval in px, from `data-default-tab` (twips); Word's 720 when absent or unreadable. */
export function defaultTabPx(text: string | null | undefined): number {
    const twips = Number(text);

    return (Number.isFinite(twips) && twips > 0 ? twips : WORD_DEFAULT_TAB_TWIPS) / TWIPS_PER_PX;
}
