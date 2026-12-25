/**
 * What a document can hold a picture as: its bytes, in one of the kinds a Word file takes (PNG, JPEG, GIF, BMP). They
 * are known by how the bytes begin, since what a picture is called and what it is are often two things.
 */
const HELD = /^data:[^,]*;base64,(?:iVBORw0KGgo|\/9j\/|R0lGOD|Qk)/;

const POINTS_PER_PIXEL = 0.75;
/** No side of a picture made here is longer, in pixels: a browser makes no larger one. */
const LONGEST = 8000;
/** A drawing without pixels of its own is made this many times finer than it is shown, so it stays sharp in print. */
const FINER = 3;
/** A photograph longer than this as a PNG becomes a JPEG, unless something shows through it. */
const HEAVY = 1_000_000;

/** Where the site serves a stored file to look at: the only address that is asked for with the sign-in. */
const STORED = '/api/v1/vfs/files/preview';
/** The number of the EXIF field that says how a photograph is turned; 1 is upright. */
const ORIENTATION = 0x0112;

export interface PictureFound {
    readonly src: string;
    /** In points, as it is by itself. */
    readonly width: number;
    readonly height: number;
}

/** Asks for a file of this site as the person signed in; null when it is not given. */
export type FileRequest = (address: string) => Promise<Blob | null>;

export const isHeld = (src: string): boolean => HELD.test(src);

/** The picture as a document can hold it, or null when it cannot be had: a web address is never asked. */
export async function pictureFrom(source: string | Blob, request: FileRequest): Promise<PictureFound | null> {
    const address = await addressFor(source, request);
    if (address === null || !isWithinReach(address)) return null;
    const picture = await loaded(address);
    if (picture === null || picture.naturalWidth === 0 || picture.naturalHeight === 0) return null;
    const turned = isTurned(address);
    const src = isHeld(address) && !turned ? address : redrawn(picture, /^data:image\/svg/i.test(address) ? FINER : 1, turned) ?? (turned ? address : null);

    return src === null ? null : { src, width: picture.naturalWidth * POINTS_PER_PIXEL, height: picture.naturalHeight * POINTS_PER_PIXEL };
}

/** A stored file is given to who is signed in, and a picture's own request does not say who that is. */
async function addressFor(source: string | Blob, request: FileRequest): Promise<string | null> {
    if (typeof source !== 'string') return bytesOf(source);
    if (/^data:/i.test(source) || !isWithinReach(source)) return source;
    const url = new URL(source, document.baseURI);
    if (url.pathname !== STORED) return source;
    // The whole address, as it was checked: a path of its own may begin with two slashes and lead to another site.
    const file = await request(url.href);

    return file?.type.startsWith('image/') ? bytesOf(file) : null;
}

/**
 * Whether a photograph lies on its side and only a note in it says how to turn it (the EXIF orientation), as a phone
 * writes them. A browser shows it upright; a program that does not read the note does not.
 */
export function isTurned(src: string): boolean {
    const start = src.indexOf(';base64,/9j/');
    if (start < 0) return false;
    // The note stands before the picture, in a part of 64 KB at most; others may stand before it.
    const head = atob(src.slice(start + 8, start + 8 + 4 * 65_536));
    const word = (at: number, little = false): number =>
        little ? head.charCodeAt(at) + 256 * head.charCodeAt(at + 1) : 256 * head.charCodeAt(at) + head.charCodeAt(at + 1);
    for (let at = 2; at + 4 < head.length && head.charCodeAt(at) === 0xff && head.charCodeAt(at + 1) !== 0xda; at += 2 + word(at + 2)) {
        if (head.charCodeAt(at + 1) !== 0xe1 || head.slice(at + 4, at + 10) !== 'Exif\0\0') continue;
        const tiff = at + 10;
        const little = head.slice(tiff, tiff + 2) === 'II';
        const long = (where: number): number => (little ? word(where, true) + 65_536 * word(where + 2, true) : 65_536 * word(where) + word(where + 2));
        const list = tiff + long(tiff + 4);
        for (let entry = 0; entry < word(list, little); entry++) {
            const field = list + 2 + 12 * entry;
            if (word(field, little) === ORIENTATION) return word(field + 8, little) >= 2 && word(field + 8, little) <= 8;
        }

        return false;
    }

    return false;
}

/** A picture in the text itself, or one of this very site. */
function isWithinReach(address: string): boolean {
    if (/^data:image\//i.test(address)) return true;
    try {
        const url = new URL(address, document.baseURI);

        return /^https?:$/.test(url.protocol) && url.origin === location.origin;
    } catch {
        return false;
    }
}

function bytesOf(file: Blob): Promise<string | null> {
    return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
    });
}

function loaded(address: string): Promise<HTMLImageElement | null> {
    return new Promise((resolve) => {
        const picture = new Image();
        picture.onload = () => resolve(picture);
        picture.onerror = () => resolve(null);
        picture.src = address;
    });
}

function redrawn(picture: HTMLImageElement, finer: number, photograph: boolean): string | null {
    const longest = Math.max(picture.naturalWidth, picture.naturalHeight);
    const scale = Math.min(finer, LONGEST / longest);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(picture.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(picture.naturalHeight * scale));
    const paper = canvas.getContext('2d');
    if (paper === null) return null;
    paper.drawImage(picture, 0, 0, canvas.width, canvas.height);
    try {
        const jpeg = (): string => canvas.toDataURL('image/jpeg', 0.92);
        if (photograph) {
            const upright = jpeg();

            return isHeld(upright) ? upright : null;
        }
        const png = canvas.toDataURL('image/png');
        if (!isHeld(png)) return null;
        if (png.length < HEAVY || showsThrough(paper, canvas)) return png;
        const smaller = jpeg();

        return isHeld(smaller) && smaller.length < png.length ? smaller : png;
    } catch {
        // The browser gives no bytes of a picture that draws on something it does not own.
        return null;
    }
}

function showsThrough(paper: CanvasRenderingContext2D, { width, height }: HTMLCanvasElement): boolean {
    try {
        const { data } = paper.getImageData(0, 0, width, height);
        for (let at = 3; at < data.length; at += 4) if (data[at] < 255) return true;

        return false;
    } catch {
        // Too large to look at: taken as it is.
        return true;
    }
}
