export const TUNING = {
    side: 1024,
    cell: 8,
    edge: 40,
    edgesX: 6,
    edgesY: 3,
    range: 70,
    cells: 16,
};
/** The verdict on a grey picture, `width` by `height`, row by row. */
export function looksLikeText(gray, width, height, tuning = TUNING) {
    const { cell: CELL, edge: EDGE, edgesX: MIN_EDGES_X, edgesY: MIN_EDGES_Y, range: MIN_RANGE } = tuning;
    const cols = Math.floor(width / CELL);
    const rows = Math.floor(height / CELL);
    if (cols < 2 || rows < 1)
        return false;
    const lettered = new Uint8Array(cols * rows);
    for (let cy = 0; cy < rows; cy += 1) {
        for (let cx = 0; cx < cols; cx += 1) {
            let ex = 0;
            let ey = 0;
            let lo = 255;
            let hi = 0;
            for (let y = cy * CELL; y < (cy + 1) * CELL; y += 1) {
                for (let x = cx * CELL; x < (cx + 1) * CELL; x += 1) {
                    const v = gray[y * width + x];
                    if (v < lo)
                        lo = v;
                    if (v > hi)
                        hi = v;
                    if (x + 1 < width && Math.abs(v - gray[y * width + x + 1]) > EDGE)
                        ex += 1;
                    if (y + 1 < height && Math.abs(v - gray[(y + 1) * width + x]) > EDGE)
                        ey += 1;
                }
            }
            if (hi - lo >= MIN_RANGE && ex >= MIN_EDGES_X && ey >= MIN_EDGES_Y)
                lettered[cy * cols + cx] = 1;
        }
    }
    // A lettered cell alone is a twig or an eye; text runs along a line.
    let joined = 0;
    for (let cy = 0; cy < rows; cy += 1) {
        for (let cx = 0; cx < cols; cx += 1) {
            if (!lettered[cy * cols + cx])
                continue;
            const beside = (cx > 0 && lettered[cy * cols + cx - 1]) ||
                (cx + 1 < cols && lettered[cy * cols + cx + 1]) ||
                (cy > 0 && lettered[(cy - 1) * cols + cx]) ||
                (cy + 1 < rows && lettered[(cy + 1) * cols + cx]);
            if (beside)
                joined += 1;
        }
    }
    return joined >= tuning.cells;
}
/** Longer than this against its short side, a picture is looked at in pieces. */
const STRIP = 2;
const MAX_PIECES = 12;
/**
 * What to look at, as rectangles of the picture. All of it, unless it is a
 * strip: scaled by its long side, an 800x11352 page is 72 pixels across and
 * its lettering is gone, so every strip was turned away as bare.
 */
export function textPieces(width, height) {
    const long = Math.max(width, height);
    const short = Math.min(width, height);
    if (!(short > 0) || long / short <= STRIP)
        return [{ x: 0, y: 0, width, height }];
    const count = Math.min(MAX_PIECES, Math.ceil(long / (short * 1.5)));
    return Array.from({ length: count }, (_, i) => {
        const from = Math.round((long * i) / count);
        const size = Math.round((long * (i + 1)) / count) - from;
        return width > height
            ? { x: from, y: 0, width: size, height }
            : { x: 0, y: from, width, height: size };
    });
}
let native;
function nativeDetector() {
    if (native !== undefined)
        return native;
    native = null;
    try {
        const Ctor = globalThis.TextDetector;
        if (typeof Ctor === 'function')
            native = new Ctor();
    }
    catch {
        // Declared but not usable here (no OS support behind it): use our own.
    }
    return native;
}
/**
 * The question for a picture in hand. Never throws: a picture whose pixels
 * cannot be read is let through, since refusing it is the error that costs a
 * translation rather than a request.
 */
export async function mayHaveText(source, width, height, tuning = TUNING) {
    const detector = tuning === TUNING ? nativeDetector() : null;
    if (detector) {
        try {
            return (await detector.detect(source)).length > 0;
        }
        catch {
            // Some platforms declare it and then fail every call; fall through.
            native = null;
        }
    }
    return textPieces(width, height).some((piece) => pieceMayHaveText(source, piece, tuning));
}
function pieceMayHaveText(source, piece, tuning) {
    const scale = Math.min(1, tuning.side / Math.max(piece.width, piece.height));
    const w = Math.max(1, Math.round(piece.width * scale));
    const h = Math.max(1, Math.round(piece.height * scale));
    try {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx)
            return true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(source, piece.x, piece.y, piece.width, piece.height, 0, 0, w, h);
        const { data } = ctx.getImageData(0, 0, w, h);
        const gray = new Uint8Array(w * h);
        for (let i = 0; i < gray.length; i += 1) {
            gray[i] = Math.round(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]);
        }
        return looksLikeText(gray, w, h, tuning);
    }
    catch {
        return true;
    }
}
