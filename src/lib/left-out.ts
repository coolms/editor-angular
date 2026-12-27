/**
 * Whether a text comes through the editor as it was, and what it would lose. A stored template is HTML that people and
 * programs wrote: a part the editor has no unit for is dropped when the text is taken in, and the next save would write
 * the file without it. So what the editor gives back is held against what was read before anybody may write over the file.
 *
 * The two have to be the same thing after thing: elements, attributes, each class and each declaration of a style, words
 * and the spaces between them, comments, the lines of a program. The marks of a template are read by a program that knows
 * no HTML, so they are compared as they are written: `{if:a > 1}` is not `{if:a &gt; 1}`, and `&#123;css}`, which shows a
 * mark, is not `{css}`, which is one.
 *
 * Only this may differ: white space where HTML shows none, the order of attributes, classes and declarations, an entity
 * for a letter, `b` for `strong` and its like, an empty paragraph, a line break at the end of a block, and what the
 * editor always gives: `GIVEN`, and what `parted` lets pass. Anything else counts, known or not.
 */

/** One thing of a text in its order: a character, an element's beginning or end, a mark, or a widget's token. */
interface Piece {
    readonly what: string;
    /** What is said of it: its attributes, or the text of a thing taken whole. */
    readonly says: ReadonlySet<string>;
    /** The inline elements it stands in, with theirs: of a character, a mark, a widget, a picture, an icon. */
    readonly around: ReadonlySet<string>;
}

/** Elements that are said of the text inside them: their order around one word means nothing. */
const INLINE: ReadonlySet<string> = new Set([
    'a', 'abbr', 'cite', 'code', 'dfn', 'em', 'font', 'ins', 'kbd', 'label', 'mark', 'q', 's', 'samp', 'small', 'span', 'strong',
    'sub', 'sup', 'time', 'u', 'var',
]);
/** Elements without an end. */
const VOID: ReadonlySet<string> = new Set(['area', 'base', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
/** Those of them that stand in a line of text. */
const IN_LINE: ReadonlySet<string> = new Set(['embed', 'img', 'input', 'wbr']);
/** Two names of one thing. */
const SAME: Readonly<Record<string, string>> = { b: 'strong', i: 'em', del: 's', strike: 's' };
/** An attribute that says what is so without it. */
const PLAIN: ReadonlySet<string> = new Set(['colspan 1', 'rowspan 1', 'start 1', 'type text/javascript']);
/** What the editor says of an element by itself, and nothing goes for it. */
const GIVEN = /^<a> (?:target _blank|rel (?:noopener|noreferrer|nofollow))$|^<table> (?:data-border-color|style min-width: .*)$/;
/** The columns the editor writes into a table that names none. */
const COLUMNS: ReadonlySet<string> = new Set(['<colgroup>', '<col>', '</colgroup>']);
/** Where the editor puts the first words into a paragraph of their own. */
const ROOMS: ReadonlySet<string> = new Set(['<li>', '<td>', '<th>', '<blockquote>', '<div>']);
const NOTHING: ReadonlySet<string> = new Set();
/** Between two inline elements of one name with nothing between them. The editor may make two of one, and never one of two. */
const APART = new RegExp(`^</(?:${[...INLINE].join('|')})>$`);
/** The signs a template is read by. Written as an entity such a sign is only shown. */
const SIGNS: ReadonlySet<string> = new Set(['{', '}', '`']);

const ENTITY = '&(?:#x?[0-9a-f]+|[a-z][a-z0-9]*);';
/** A text in backticks: any sign may stand in it, a backtick behind a backslash. */
const QUOTED = '`(?:\\\\`|[^`\\\\]|\\\\(?!`))*`';
/** What a template takes whole, up to its end. */
const BLOCK = '\\{(?<block>verbatim|comment|css|js)\\}[\\s\\S]*?\\{end\\k<block>\\}|\\{comment:[^}]*\\}';
/** Two braces, which show one. */
const BRACES = '\\{\\{|\\}\\}';
const MARK = `\\{/?[a-z%](?:${QUOTED}|[^{}<\\x60]|<(?![a-z/!]))*\\}`;
const AS_WRITTEN = new RegExp(`(?<mark>${BLOCK}|${BRACES}|${MARK})|${ENTITY}`, 'giu');
const TOKEN = new RegExp([
    `(?<taken>${BLOCK})`,
    '<!--(?<comment>[\\s\\S]*?)-->',
    '<(?<raw>script|style)\\b(?<rawSays>(?:"[^"]*"|\'[^\']*\'|[^"\'>])*)>(?<rawText>[\\s\\S]*?)</\\k<raw>\\s*>',
    '<(?<tag>!doctype|/?[a-z][a-z0-9-]*)(?<tagSays>(?:"[^"]*"|\'[^\']*\'|[^"\'>])*)>',
    `\\{widget:(?<widget>(?:${QUOTED}|[^\\s}\\x60])+)(?<widgetSays>(?:${QUOTED}|[^}\\x60])*)\\}`,
    `(?<mark>${BRACES}|${MARK})`,
    ENTITY,
    '[\\s\\S]',
].join('|'), 'giu');
const ATTRIBUTE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
const PARAMETER = new RegExp(`(?:${QUOTED}|"[^"]*"|[^\\s\\x60"])+`, 'gu');

let scribe: HTMLElement | null = null;
const scribble = (): HTMLElement => scribe ??= document.implementation.createHTMLDocument('').createElement('i');

/** A text with the letters its entities stand for. The signs of a template stay entities, all in one writing, and its marks stay as they are. */
function plain(text: string): string {
    if (!text.includes('&')) return text;

    return text.replace(AS_WRITTEN, (whole, ...rest) => {
        if ((rest.at(-1) as { readonly mark?: string }).mark !== undefined) return whole;
        const place = scribble();
        place.innerHTML = whole;
        const letter = place.textContent ?? '';

        return SIGNS.has(letter) ? `&#${letter.charCodeAt(0)};` : letter;
    });
}

/** A style's declarations, each in the browser's own writing; as it is written where the browser does not know it or a template's mark stands in it. */
function declarations(style: string): string[] {
    const place = scribble(), written = (one: string): string => `style ${one.replace(/\s+/g, ' ').replace(/\s*:\s*/, ': ')}`;

    return style.split(';').map((one) => one.trim()).filter((one) => one !== '').flatMap((one) => {
        place.style.cssText = style.includes('{') ? '' : one;
        const known = [...place.style].map((name) => `style ${name}: ${place.style.getPropertyValue(name)}${place.style.getPropertyPriority(name) === '' ? '' : ' !important'}`);

        return known.length > 0 ? known : [written(one)];
    });
}

/** What the attributes of an element say, one entry for each class and each declaration. */
function said(attributes: string): ReadonlySet<string> {
    const all = new Set<string>();
    for (const [, name, double, single, bare] of attributes.replace(/\/\s*$/, '').matchAll(ATTRIBUTE)) {
        const key = name.toLowerCase(), value = plain(double ?? single ?? bare ?? '');
        if (key === 'class' || key === 'rel') value.split(/\s+/).filter((one) => one !== '').forEach((one) => all.add(`${key} ${one}`));
        else if (key === 'style') declarations(value).forEach((one) => all.add(one));
        else if (!PLAIN.has(`${key} ${value}`)) all.add(value === '' ? key : `${key} ${value}`);
    }

    return all.size === 0 ? NOTHING : all;
}

/** The parameters of a widget, each as it is written; quotes around a value mean nothing. */
const parameters = (written: string): ReadonlySet<string> => new Set([...written.matchAll(PARAMETER)].map(([one]) => one.replace(/^([^=]+)="([^"]*)"$/, '$1=$2')));

/** A character, and not an element, a widget, a mark or a comment. */
const isLetter = (what: string): boolean => /^.$/su.test(what);
/** A thing taken whole, whose text is not for a line that names it. */
const isWhole = (what: string): boolean => /^(?:<!-- -->|<script>|<style>|\{(?:verbatim|comment|css|js)\})$/.test(what);

/** A text as its things, in their order. */
function pieces(text: string): Piece[] {
    const all: Piece[] = [];
    /** The inline elements that are open, what they say together, and how many things so far stood in one. */
    const open: { readonly name: string; readonly says: ReadonlySet<string>; readonly from: number }[] = [];
    let around: ReadonlySet<string> = NOTHING, told = 0;
    /** A paragraph that has nothing in it yet, whether one is open, and a line break that nothing follows yet. */
    let paragraph: ReadonlySet<string> | null = null, inParagraph = false, broken: ReadonlySet<string> | null = null;
    /** Whether the last thing stood in a line of text, and white space came after it. */
    let inText = false, space = false;
    /** In a text written as it is, the white space since its last letter, null outside one; and whether a letter came. */
    let white: string | null = null, begun = false;
    /** The inline elements that ended since the last thing in a line, and the bodies of the table so far. */
    let ended: { readonly name: string; readonly at: number }[] = [], bodies = 0;

    /** The paragraph and the line break that waited for something to follow. */
    const follow = (): void => {
        if (paragraph !== null) {
            all.push({ what: '<p>', says: paragraph, around: NOTHING });
            paragraph = null;
            inParagraph = true;
        }
        if (broken !== null) all.push({ what: '<br>', says: broken, around: NOTHING });
        broken = null;
    };
    const put = (what: string, says: ReadonlySet<string>, stands: ReadonlySet<string> | null = null): void => {
        const apart = space && inText && stands !== null && broken === null;
        follow();
        if (apart) all.push({ what: ' ', says: NOTHING, around: NOTHING });
        space = false;
        inText = stands !== null;
        if (stands !== null) told++;
        all.push({ what, says, around: stands ?? NOTHING });
    };
    /** Where a block begins or ends: a paragraph ends with it, and what nothing followed is nothing, unless something is said of it. */
    const endParagraph = (): void => {
        if (broken?.size === 0) broken = null;
        if (broken !== null || (paragraph !== null && paragraph.size > 0)) follow();
        paragraph = broken = null;
        space = inText = false;
        ended = [];
        if (inParagraph) all.push({ what: '</p>', says: NOTHING, around: NOTHING });
        inParagraph = false;
    };
    const surround = (): void => {
        around = open.length === 0 ? NOTHING : new Set(open.flatMap(({ name, says }) => [
            ...(name === 'span' ? [] : [`<${name}>`]), ...[...says].map((one) => `<${name}> ${one}`),
        ]));
    };
    /** Something that stands in a line of text. */
    const inline = (what: string, says: ReadonlySet<string> = NOTHING): void => {
        if (white !== null) {
            for (const one of begun ? white : white.replace(/^\s*\n/, '')) all.push({ what: one, says: NOTHING, around: NOTHING });
            white = '';
            begun = true;
        }
        put(what, says, around);
    };

    for (const { 0: whole, groups } of text.replace(/\r\n?/g, '\n').matchAll(TOKEN)) {
        const { taken, block, comment, raw, rawSays, rawText, tag, tagSays, widget, widgetSays, mark } = groups as Readonly<Record<string, string | undefined>>;
        if (taken !== undefined) {
            inline(`{${block ?? 'comment'}}`, new Set([taken]));
        } else if (comment !== undefined) {
            inline('<!-- -->', new Set([comment]));
        } else if (raw !== undefined) {
            inline(`<${raw.toLowerCase()}>`, new Set([...said(rawSays ?? ''), rawText ?? '']));
        } else if (widget !== undefined) {
            inline(`{widget:${widget}}`, parameters(widgetSays ?? ''));
        } else if (tag !== undefined) {
            const ends = tag.startsWith('/'), written = tag.slice(ends ? 1 : 0).toLowerCase(), name = SAME[written] ?? written;
            const says = ends ? NOTHING : said(tagSays ?? '');
            if (name === 'br') {
                if (broken !== null) follow();
                broken = says;
                space = false;
            } else if (INLINE.has(name)) {
                const beside = !ends && !space && broken === null && !white && (name !== 'span' || says.size > 0) && ended.some((one) => one.name === name && one.at === told);
                if (beside) all.push({ what: `</${name}>`, says: NOTHING, around: NOTHING });
                const at = ends ? open.map((one) => one.name).lastIndexOf(name) : open.push({ name, says, from: told });
                const was = ends && at >= 0 ? open.splice(at, 1)[0] : null;
                surround();
                // An inline element that nothing told of is a thing of its own, as an icon is.
                if (was !== null && was.from === told && was.says.size > 0) inline(`<${name}>`, was.says);
                if (was !== null) ended.push({ name, at: told });
            } else if (name === 'p') {
                endParagraph();
                paragraph = ends ? null : says;
            } else if (name === 'tbody' && says.size === 0 && (ends || bodies++ === 0)) {
                // The browser puts one into every table.
            } else if (ends) {
                endParagraph();
                if (name === 'pre') white = null;
                if (!VOID.has(name)) put(`</${name}>`, NOTHING);
            } else if (IN_LINE.has(name)) {
                inline(`<${name}>`, says);
            } else {
                endParagraph();
                put(`<${name}>`, says);
                if (name === 'table') bodies = 0;
                if (name === 'pre') {
                    white = '';
                    begun = false;
                }
            }
        } else if (mark !== undefined) {
            // HTML shows one space for several, in a mark as elsewhere; a no-break space is a sign no template can read.
            inline(white === null ? mark.replace(/[ \t\n\f]+/g, ' ') : mark);
        } else {
            const letters = plain(whole);
            for (const one of /^&#\d+;$/.test(letters) ? [letters] : letters) {
                if (!/^[ \t\n\f]$/.test(one)) inline(one);
                else if (white === null) space = true;
                else white += one;
            }
        }
    }
    endParagraph();

    return all;
}

/** Whether the same is said of the second as of the first, but for what the editor always gives. */
function saysSame(one: ReadonlySet<string>, other: ReadonlySet<string>, element = ''): boolean {
    return one === other || ([...one].every((each) => other.has(each)) && [...other].every((each) => one.has(each) || GIVEN.test(element + each)));
}

/** What is said of a thing by an element around it, without that element. */
const bare = (one: string): string => one.replace(/^<[a-z]+> /, '');

/** The things a person knows by name, each with how often it is there. */
function named(all: readonly Piece[]): Map<string, number> {
    const many = new Map<string, number>();
    const count = (name: string): void => void many.set(name, (many.get(name) ?? 0) + 1);
    let before: ReadonlySet<string> = NOTHING;
    for (const { what, says, around } of all) {
        if (/^\s$/.test(what) || what.startsWith('</')) continue;
        if (!isLetter(what)) {
            count(what);
            if (!isWhole(what)) says.forEach((one) => count(one));
        }
        // Once for what stands in it together, not once for each letter of it.
        if (around !== before) around.forEach((one) => { if (!before.has(one)) count(bare(one)); });
        before = around;
    }

    return many;
}

/** Where the second text stops being the first: how far each was read, or null when they are the same to the end. */
function parted(had: readonly Piece[], has: readonly Piece[]): readonly [number, number] | null {
    let at = 0;
    /**
     * What the editor puts in by itself: a paragraph around the first words of an item or a cell and around a picture of the
     * media library, which stands in a line of text here, the columns of a table, and an inline element taken apart.
     */
    const given = (): boolean => {
        const { what, says } = has[at];
        const first = at > 0 && ROOMS.has(has[at - 1].what), picture = at + 1 < has.length && has[at + 1].what.startsWith('{widget:media:');
        if (what === '<p>') return says.size === 0 && (first || picture);

        // The end of a paragraph more is the end of one of these: any other was stopped at where it began.
        return what === '</p>' || (COLUMNS.has(what) && [...says].every((one) => one.startsWith('style min-width: '))) || APART.test(what);
    };
    for (const [i, { what, says, around }] of had.entries()) {
        while (at < has.length && !(has[at].what === what && saysSame(says, has[at].says, `${what} `) && saysSame(around, has[at].around))) {
            if (!given()) return [i, at];
            at++;
        }
        if (at++ >= has.length) return [i, has.length];
    }
    for (; at < has.length; at++) if (!given()) return [had.length, at];

    return null;
}

/**
 * What of the first text is not in the second, by name and the most frequent first; empty when the second is the first.
 * When every name is there as often as before and the text is still not the same, what is missing at the first such place
 * is named, or it is said in words.
 */
export function leftOut(before: string, after: string): readonly string[] {
    if (before === after || before.trim() === '') return [];
    const had = pieces(before), has = pieces(after), place = parted(had, has);
    if (place === null) return [];

    const now = named(has);
    const gone = [...named(had)].map(([name, many]) => [name, many - (now.get(name) ?? 0)] as const).filter(([, many]) => many > 0);
    if (gone.length > 0) return gone.sort(([, one], [, other]) => other - one).map(([name, many]) => (many === 1 ? name : `${name} ${many} times`));

    // As many as before by name, and one of them no longer says all it said, or no longer stands in all it stood in.
    const [missed, at] = place, one = had[missed] as Piece | undefined, other = one && has.slice(at).find(({ what }) => what === one.what);
    if (one !== undefined && other !== undefined) {
        const less = [...[...one.says].filter((each) => !other.says.has(each)), ...[...one.around].filter((each) => !other.around.has(each)).map(bare)];
        if (less.length > 0) return isWhole(one.what) ? [one.what] : less;
    }
    const many = (all: readonly Piece[], what: (one: string) => boolean): number => all.filter((each) => what(each.what)).length;
    if (many(had, (each) => each === '\n') > many(has, (each) => each === '\n')) return ['some of its lines'];
    const isWord = (what: string): boolean => isLetter(what) && !/^[ \t]$/.test(what);
    if (many(had, isWord) > many(has, isWord)) return ['some of its words'];
    const parts = (all: readonly Piece[]): string => all.map(({ what, says, around }) => [what, ...[...says, ...around].sort()].join(' ')).sort().join(' ');

    return [parts(had) === parts(has) ? 'the order of its parts' : 'the way it is written'];
}
