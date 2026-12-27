/**
 * What a text loses on its way through the editor. A stored template is HTML that people and programs wrote: a part the
 * editor has no unit for is dropped when the text is taken in, and the next save would write the file without it. So what
 * the editor gives back is held against what was read before anybody may write over the file.
 *
 * Told as a loss: an element, an attribute, one class of several, one declaration of a style, a word, a comment, a line
 * of a text written as it is, or parts that came out in another order. Not a loss: other white space, the order of
 * attributes, an entity written another way, `b` for `strong` and its like, an empty paragraph, a line break at the end
 * of a block, and anything that was added.
 */

/** One thing of a text in its order: a character, an element's beginning or end, or a widget's token. */
interface Piece {
    readonly what: string;
    /** What is said of it: its attributes. */
    readonly says: ReadonlySet<string>;
    /** The inline elements it stands in, with theirs: of a character, a widget, a picture, an icon. */
    readonly around: ReadonlySet<string>;
}

/** Elements that are said of the text inside them: their order around one word means nothing. */
const INLINE: ReadonlySet<string> = new Set([
    'a', 'abbr', 'cite', 'code', 'dfn', 'em', 'font', 'ins', 'kbd', 'label', 'mark', 'q', 's', 'samp', 'small', 'span', 'strong',
    'sub', 'sup', 'time', 'u', 'var',
]);
/** Elements without an end. */
const VOID: ReadonlySet<string> = new Set(['area', 'base', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
/** Two names of one thing. */
const SAME: Readonly<Record<string, string>> = { b: 'strong', i: 'em', del: 's', strike: 's' };
/** An attribute that says what is so without it. */
const PLAIN: ReadonlySet<string> = new Set(['colspan 1', 'rowspan 1', 'start 1', 'type text/javascript']);
const NOTHING: ReadonlySet<string> = new Set();

const TOKEN = new RegExp([
    '<!--([\\s\\S]*?)-->',
    '<(script|style)\\b((?:"[^"]*"|\'[^\']*\'|[^"\'>])*)>([\\s\\S]*?)</\\2\\s*>',
    '<(!doctype|/?[a-z][a-z0-9-]*)((?:"[^"]*"|\'[^\']*\'|[^"\'>])*)>',
    '\\{widget:([^\\s}]+)([^}]*)\\}',
    '&(?:#x?[0-9a-f]+|[a-z][a-z0-9]*);',
    '[\\s\\S]',
].join('|'), 'giu');
const ATTRIBUTE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

let scribe: HTMLElement | null = null;
const scribble = (): HTMLElement => scribe ??= document.implementation.createHTMLDocument('').createElement('i');

/** The text an entity stands for. */
function plain(text: string): string {
    if (!text.includes('&')) return text;
    const place = scribble();
    place.innerHTML = text.replace(/</g, '&lt;');

    return place.textContent ?? '';
}

/** A style's declarations, each in the browser's own writing; as they are written where a template's mark stands in one. */
function declarations(style: string): string[] {
    const place = scribble();
    if (!style.includes('{')) {
        place.style.cssText = style;
        if (place.style.length > 0) return [...place.style].map((name) => `style ${name}: ${place.style.getPropertyValue(name)}`);
    }

    return style.split(';').map((one) => one.replace(/\s+/g, ' ').replace(/\s*:\s*/, ': ').trim()).filter((one) => one !== '').map((one) => `style ${one}`);
}

/** What the attributes of an element say, one entry for each class and each declaration. */
function said(attributes: string): ReadonlySet<string> {
    const all = new Set<string>();
    for (const [, name, double, single, bare] of attributes.replace(/\/\s*$/, '').matchAll(ATTRIBUTE)) {
        const key = name.toLowerCase(), value = plain(double ?? single ?? bare ?? '').replace(/\s+/g, ' ').trim();
        if (key === 'class' || key === 'rel') value.split(' ').filter((one) => one !== '').forEach((one) => all.add(`${key} ${one}`));
        else if (key === 'style') declarations(value).forEach((one) => all.add(one));
        else if (!PLAIN.has(`${key} ${value}`)) all.add(value === '' ? key : `${key} ${value}`);
    }

    return all.size === 0 ? NOTHING : all;
}

/** A character, and not an element, a widget or a comment. */
const isLetter = (what: string): boolean => /^.$/su.test(what);

/** A text as its things, in their order. */
function pieces(text: string): Piece[] {
    const all: Piece[] = [];
    /** The inline elements that are open, what they say together, and how many things so far stood in one. */
    const open: { readonly name: string; readonly says: ReadonlySet<string>; readonly from: number }[] = [];
    let around: ReadonlySet<string> = NOTHING, told = 0;
    /** A paragraph that has nothing in it yet, and a line break that nothing follows yet: neither counts by itself. */
    let paragraph: ReadonlySet<string> | null = null, broken = false;
    /** In a text written as it is, the lines that ended since its last letter; -1 before the first, null outside one. */
    let lines: number | null = null;

    const put = (what: string, says: ReadonlySet<string>, stands: ReadonlySet<string> = NOTHING): void => {
        if (paragraph !== null) {
            all.push({ what: '<p>', says: paragraph, around: NOTHING });
            paragraph = null;
        }
        if (broken) {
            all.push({ what: '<br>', says: NOTHING, around: NOTHING });
            broken = false;
        }
        if (stands !== NOTHING) told++;
        all.push({ what, says, around: stands });
    };
    const surround = (): void => {
        around = open.length === 0 ? NOTHING : new Set(open.flatMap(({ name, says }) => [
            ...(name === 'span' ? [] : [`<${name}>`]), ...[...says].map((one) => `<${name}> ${one}`),
        ]));
    };

    for (const [whole, comment, raw, rawSays, rawText, tag, tagSays, widget, widgetSays] of text.matchAll(TOKEN)) {
        if (comment !== undefined) {
            put('<!-- -->', new Set([comment.replace(/\s+/g, ' ').trim()]));
        } else if (raw !== undefined) {
            put(`<${raw.toLowerCase()}>`, new Set([...said(rawSays), rawText.replace(/\s+/g, ' ').trim()]));
        } else if (widget !== undefined) {
            put(`{widget:${widget}}`, said(widgetSays), around);
        } else if (tag !== undefined) {
            const ends = tag.startsWith('/'), written = tag.slice(ends ? 1 : 0).toLowerCase(), name = SAME[written] ?? written;
            const says = ends ? NOTHING : said(tagSays);
            if (name === 'br') {
                if (broken) put('<br>', NOTHING);
                else broken = true;
            } else if (INLINE.has(name)) {
                const at = ends ? open.map((one) => one.name).lastIndexOf(name) : open.push({ name, says, from: told });
                const was = ends && at >= 0 ? open.splice(at, 1)[0] : null;
                surround();
                // An inline element that nothing told of is a thing of its own, as an icon is.
                if (was !== null && was.from === told && was.says.size > 0) put(`<${name}>`, was.says, around);
            } else if (name === 'p') {
                if (paragraph !== null && paragraph.size > 0) put('<p>', NOTHING);
                broken = false;
                paragraph = ends ? null : says;
            } else if (name === 'tbody' && says.size === 0) {
                // The browser puts one into every table.
            } else if (ends) {
                paragraph = null;
                broken = false;
                if (name === 'pre') lines = null;
                if (!VOID.has(name)) put(`</${name}>`, NOTHING);
            } else {
                paragraph = null;
                put(`<${name}>`, says, VOID.has(name) ? around : NOTHING);
                if (name === 'pre') lines = -1;
            }
        } else {
            for (const one of plain(whole)) {
                if (!/\s/.test(one)) {
                    if (lines !== null) {
                        for (; lines > 0; lines--) put('\n', NOTHING);
                        lines = 0;
                    }
                    put(one, NOTHING, around);
                } else if (one === '\n' && lines !== null && lines >= 0) {
                    lines++;
                }
            }
        }
    }

    return all;
}

/** Whether everything said of the first is said of the second too. */
const within = (one: ReadonlySet<string>, other: ReadonlySet<string>): boolean => one === other || [...one].every((each) => other.has(each));

/** What is said of a thing by an element around it, without that element. */
const bare = (one: string): string => one.replace(/^<[a-z]+> /, '');

/** The things a person knows by name, each with how often it is there. */
function named(all: readonly Piece[], text: string): Map<string, number> {
    const many = new Map<string, number>();
    const count = (name: string): void => void many.set(name, (many.get(name) ?? 0) + 1);
    let before: ReadonlySet<string> = NOTHING;
    for (const { what, says, around } of all) {
        if (what === '\n' || what.startsWith('</')) continue;
        if (!isLetter(what)) {
            count(what);
            if (what !== '<!-- -->' && what !== '<script>' && what !== '<style>') says.forEach((one) => count(one));
        }
        // Once for what stands in it together, not once for each letter of it.
        if (around !== before) around.forEach((one) => { if (!before.has(one)) count(bare(one)); });
        before = around;
    }
    for (const [mark] of text.matchAll(/\{(?!widget:)\/?[a-z%][^{}]*\}/gi)) count(plain(mark));

    return many;
}

/**
 * What of the first text is not in the second, by name and the most frequent first; empty when nothing is missing. When
 * every name is there as often as before and the text is still not the same, what is missing at the first such place is
 * named, or in words that the order is another one.
 */
export function leftOut(before: string, after: string): readonly string[] {
    if (before === after || before.trim() === '') return [];
    const had = pieces(before), has = pieces(after);
    let at = 0;
    const missed = had.findIndex(({ what, says, around }) => {
        const from = at;
        while (at < has.length && !(has[at].what === what && within(says, has[at].says) && within(around, has[at].around))) at++;
        if (at++ < has.length) return false;
        at = from;

        return true;
    });
    if (missed < 0) return [];

    const now = named(has, after);
    const gone = [...named(had, before)].map(([name, many]) => [name, many - (now.get(name) ?? 0)] as const).filter(([, many]) => many > 0);

    if (gone.length === 0) {
        // As many as before by name, and one of them no longer around all it was around.
        const { what, says, around } = had[missed], other = has.slice(at).find((one) => one.what === what);
        const less = other === undefined ? [] : [...[...says].filter((one) => !other.says.has(one)), ...[...around].filter((one) => !other.around.has(one)).map(bare)];
        if (less.length > 0) return less;
        const many = (all: readonly Piece[], what: (one: string) => boolean): number => all.filter((one) => what(one.what)).length;
        if (many(had, (one) => one === '\n') > many(has, (one) => one === '\n')) return ['some of its lines'];

        return [many(had, isLetter) > many(has, isLetter) ? 'some of its words' : 'the order of its parts'];
    }

    return gone.sort(([, one], [, other]) => other - one).map(([name, many]) => (many === 1 ? name : `${name} ${many} times`));
}
