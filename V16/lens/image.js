import { fetchImageBlob } from './lens/client.js';
import { faceOf, markShape } from './likeness.js';
/**
 * Chromium's rule: shrink only when the image is both large in area and
 * oversized on a side. A 1600x900 screenshot is left alone, which is exactly
 * where downscaling would cost OCR accuracy for nothing.
 *
 * lens::ShouldDownscaleSize, components/lens/lens_bitmap_processing.cc
 */
export function targetSize(width, height, { maxArea, maxSide }) {
    if (width * height <= maxArea || (width <= maxSide && height <= maxSide)) {
        return { width, height };
    }
    const scale = Math.min(maxSide / width, maxSide / height);
    return {
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
    };
}
export function sourceSize(source) {
    if (source instanceof HTMLImageElement) {
        return { width: source.naturalWidth, height: source.naturalHeight };
    }
    // A video's frame is videoWidth, not the box it is displayed in.
    if (source instanceof HTMLVideoElement) {
        return { width: source.videoWidth, height: source.videoHeight };
    }
    return { width: source.width, height: source.height };
}
/**
 * The pixels a target already has on the page, if it has any of its own.
 *
 * An `<img>` that has not decoded yet, and a background, have none - those go
 * round by URL instead. A canvas and a video always do, and there is no URL to
 * fall back on for either, so what they hold is all there will ever be.
 */
function ownPixels(target) {
    if (target.kind === 'canvas')
        return target.element;
    if (target.kind === 'video') {
        const video = target.element;
        return video.videoWidth && video.videoHeight ? video : null;
    }
    if (target.kind === 'img') {
        const img = target.element;
        return img.naturalWidth && img.naturalHeight ? img : null;
    }
    return null;
}
/**
 * A short, stable name for what this picture *is*.
 *
 * Keyed on content rather than address, because the address is the unreliable
 * half: a CDN serves the same photo under a dozen URLs, a reader re-mints a
 * blob: URL on every load, and neither survives a reload. The same pixels,
 * wherever they came from, answer to the same name.
 *
 * Taken from a fixed 128x128 downscale, so the cost does not depend on the
 * image and no JPEG encode is needed - the encode is the expensive half of a
 * miss, and this runs before it. The natural size joins the hash because two
 * pictures that differ only in resolution are not the same upload.
 *
 * Downscaling is deterministic within a browser but not promised across
 * versions; the worst an upgrade can do is miss and ask Lens again.
 */
const FINGERPRINT_SIZE = 128;
/** Both names from one downscale: the second costs a loop over pixels already read. */
export function identify(source, width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = FINGERPRINT_SIZE;
    canvas.height = FINGERPRINT_SIZE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx)
        return { hash: '', face: null };
    try {
        ctx.drawImage(source, 0, 0, FINGERPRINT_SIZE, FINGERPRINT_SIZE);
        const { data } = ctx.getImageData(0, 0, FINGERPRINT_SIZE, FINGERPRINT_SIZE);
        // FNV-1a over two offset lanes: one 32-bit lane collides often enough to
        // matter across a few thousand pictures, two do not, and both are one pass.
        let a = 0x811c9dc5;
        let b = 0x01000193;
        for (let i = 0; i < data.length; i += 1) {
            a = Math.imul(a ^ data[i], 0x01000193);
            b = Math.imul(b + data[i] + i, 0x85ebca6b);
        }
        const lane = (n) => (n >>> 0).toString(36);
        return {
            hash: `${lane(a)}.${lane(b)}.${width}x${height}`,
            face: faceOf(data, FINGERPRINT_SIZE, width, height),
        };
    }
    catch {
        // A tainted canvas has no readable pixels, so it has no fingerprint; the
        // caller falls back to the address.
        return { hash: '', face: null };
    }
}
export function fingerprint(source, width, height) {
    return identify(source, width, height).hash;
}
/**
 * The strip of each box in this picture, for comparing lines (`likeness.ts`).
 *
 * Drawn by the browser from the region straight to the strip, which filters
 * the way it does for any downscale, so the same line in a thumbnail and in its
 * original comes out alike. An empty array when the pixels cannot be read.
 */
export function markStrips(source, width, height, boxes) {
    const strips = [];
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx)
        return strips;
    try {
        for (const box of boxes) {
            const pw = box.w * width;
            const ph = box.h * height;
            const shape = markShape(pw, ph);
            canvas.width = shape.w;
            canvas.height = shape.h;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(source, box.x * width, box.y * height, pw, ph, 0, 0, shape.w, shape.h);
            const { data } = ctx.getImageData(0, 0, shape.w, shape.h);
            const gray = new Uint8Array(shape.w * shape.h);
            for (let i = 0; i < gray.length; i += 1) {
                gray[i] = Math.round(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]);
            }
            strips.push(gray);
        }
    }
    catch {
        return [];
    }
    return strips;
}
/** Draw, then JPEG-encode at Chromium's quality. Throws if the canvas is tainted. */
export async function encodeForUpload(source, settings, release = () => { }) {
    const natural = sourceSize(source);
    const { width, height } = targetSize(natural.width, natural.height, settings);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx)
        throw new Error('Could not get a 2d canvas context');
    // JPEG has no alpha; white is what a browser would have shown behind it.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(source, 0, 0, width, height);
    // toBlob reports a tainted canvas asynchronously as a null blob in some
    // engines and as a throw in others, so both are treated as "re-fetch".
    const jpeg = await new Promise((resolve, reject) => {
        try {
            canvas.toBlob(resolve, 'image/jpeg', settings.jpegQuality);
        }
        catch (e) {
            reject(e);
        }
    });
    if (!jpeg)
        throw new Error('Canvas is tainted');
    return {
        imageBytes: new Uint8Array(await jpeg.arrayBuffer()),
        width,
        height,
        source,
        sourceWidth: natural.width,
        sourceHeight: natural.height,
        release,
    };
}
/**
 * The pixels of one region, encoded the way the whole picture is.
 *
 * A region search sends the crop itself, not just its box: Chromium's
 * `DownscaleAndEncodeBitmapRegionIfNeeded` cuts it from the full-resolution
 * screenshot, so fine print the whole-image downscale lost is legible again.
 * Here that is the decoded source at natural size, which is the same thing.
 * The box is normalised to the picture, as Lens takes it.
 */
export async function encodeRegion(image, box, settings) {
    const W = image.sourceWidth;
    const H = image.sourceHeight;
    const sx = Math.max(0, Math.floor((box.cx - box.w / 2) * W));
    const sy = Math.max(0, Math.floor((box.cy - box.h / 2) * H));
    const sw = Math.max(1, Math.min(W - sx, Math.ceil(box.w * W)));
    const sh = Math.max(1, Math.min(H - sy, Math.ceil(box.h * H)));
    return encodeRect(image.source, { x: sx, y: sy, width: sw, height: sh }, settings);
}
/**
 * One rectangle of the source, in its own pixels, under the same budget as a
 * whole picture. A region search and a tile of a long strip are both this: a
 * part sent as if it were the picture, so it gets the resolution the whole
 * could not have.
 */
export async function encodeRect(source, rect, settings) {
    const { width, height } = targetSize(rect.width, rect.height, settings);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx)
        throw new Error('Could not get a 2d canvas context');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(source, rect.x, rect.y, rect.width, rect.height, 0, 0, width, height);
    const jpeg = await new Promise((resolve, reject) => {
        try {
            canvas.toBlob(resolve, 'image/jpeg', settings.jpegQuality);
        }
        catch (e) {
            reject(e);
        }
    });
    if (!jpeg)
        throw new Error('Canvas is tainted');
    return { bytes: new Uint8Array(await jpeg.arrayBuffer()), width, height };
}
/** Wait for an image to be drawable, but not for ever: a lazy one may never load. */
async function decoded(image) {
    if (typeof image.decode !== 'function')
        return;
    await Promise.race([image.decode().catch(() => { }), new Promise((resolve) => setTimeout(resolve, 2000))]);
}
/** Whether an error is the browser refusing to export cross-origin pixels. */
export function isTainted(error) {
    const e = error;
    return e?.name === 'SecurityError' || /taint|insecure|cross-origin/i.test(e?.message ?? '');
}
/**
 * The picture's own bytes, fetched through the transport: clean whatever the
 * page's copy is. The last rung of the ladder, and what an encode that turned
 * out tainted after all falls back to.
 */
async function sourceFromBytes(url) {
    const blob = await fetchImageBlob(url);
    try {
        const bitmap = await createImageBitmap(blob);
        return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    }
    catch (error) {
        // createImageBitmap takes no SVG, and a logo is often one. A blob: address
        // is our own origin, so the same bytes as an <img> draw clean.
        const image = await imageFromBlob(blob).catch(() => null);
        if (!image)
            throw error;
        return {
            source: image.element,
            width: image.element.naturalWidth,
            height: image.element.naturalHeight,
            release: image.release,
        };
    }
}
async function imageFromBlob(blob) {
    const address = URL.createObjectURL(blob);
    const element = new Image();
    element.src = address;
    try {
        await element.decode();
    }
    catch (error) {
        URL.revokeObjectURL(address);
        throw error;
    }
    if (!element.naturalWidth || !element.naturalHeight) {
        URL.revokeObjectURL(address);
        throw new Error('The image has no size of its own');
    }
    return { element, release: () => URL.revokeObjectURL(address) };
}
/**
 * Re-request the same URL with CORS so the canvas stays clean.
 *
 * Most image hosts - pbs.twimg.com among them - send
 * `Access-Control-Allow-Origin: *`, but a plain <img> in the page is not
 * *requested* with CORS, so drawing it taints the canvas anyway. Asking again
 * with crossOrigin set usually comes straight out of the HTTP cache and makes
 * the pixels readable, which avoids needing a GM request, and therefore avoids
 * needing permission for the image's host at all.
 */
function loadWithCors(url) {
    return new Promise((resolve, reject) => {
        const probe = new Image();
        probe.crossOrigin = 'anonymous';
        probe.decoding = 'sync';
        probe.onload = () => resolve(probe);
        probe.onerror = () => reject(new Error('CORS load failed'));
        probe.src = url;
    });
}
/**
 * Get the image into Chromium's upload shape.
 *
 * The ladder is `acquireSource`'s - the element as it stands, the same URL
 * re-requested with CORS, then the raw bytes - and the encode is
 * `encodeForUpload`'s. This used to be a third copy of both, written before
 * either was split out, and the two drifted: only one of them tested whether
 * the pixels could be read back before trusting them. A caller that wants the
 * pixels without the encode (a cache hit does not need an upload) uses
 * `acquireSource` directly; one that wants the whole thing comes here.
 *
 * Only the last rung needs permission for the image's host, and it is rarely
 * reached.
 */
export async function prepareImage(target, settings) {
    const acquired = await acquireSource(target);
    try {
        // The caller releases the source through the result, once it is done
        // drawing from it; if the encode fails nobody else will.
        return await encodeForUpload(acquired.source, settings, acquired.release);
    }
    catch (error) {
        acquired.release();
        if (!isTainted(error) || !target.url)
            throw error;
    }
    // Readable by every test and tainted all the same: the bytes are clean.
    const fetched = await sourceFromBytes(target.url);
    try {
        return await encodeForUpload(fetched.source, settings, fetched.release);
    }
    catch (error) {
        fetched.release();
        throw error;
    }
}
/**
 * Cheap test for whether this source can be read back out of a canvas.
 *
 * A canvas of its own each time: taint is for the life of a canvas, so one
 * shared probe that met a cross-origin picture said "unreadable" about every
 * clean one after it. And the picture must be decoded first - drawing one
 * that is not yet is a silent no-op, which taints nothing, so the test passed
 * and the real encode then threw "Tainted canvases may not be exported".
 */
function readable(candidate) {
    try {
        const probe = document.createElement('canvas');
        probe.width = 1;
        probe.height = 1;
        const ctx = probe.getContext('2d');
        if (!ctx)
            return false;
        ctx.drawImage(candidate, 0, 0, 1, 1);
        ctx.getImageData(0, 0, 1, 1);
        return true;
    }
    catch {
        return false;
    }
}
/**
 * The pixels, if they are to be had for next to nothing; null if not.
 *
 * For a question about a picture nobody has asked to translate. The element as
 * it stands costs nothing, and the CORS request usually comes out of the HTTP
 * cache and is allowed wherever the picture was; `network: false` leaves even
 * that out. Never the transport, which can ask the person for permission.
 */
export async function peekSource(target, options) {
    const own = ownPixels(target);
    if (own instanceof HTMLImageElement)
        await decoded(own);
    if (own && readable(own))
        return { source: own, ...sourceSize(own) };
    if (!options.network || !target.url)
        return null;
    try {
        const cors = await loadWithCors(target.url);
        return readable(cors) ? { source: cors, ...sourceSize(cors) } : null;
    }
    catch {
        return null;
    }
}
/**
 * Decoded pixels only, without the JPEG encode.
 *
 * On a cache hit the bytes are never uploaded, so encoding them is pure waste -
 * and the encode is the expensive half. The same three-step ladder applies:
 * the element as it stands, the URL re-requested with CORS, then the raw bytes.
 */
export async function acquireSource(target, options = {}) {
    // Asked again after an encode came out tainted: straight to the clean rung.
    if (options.bytes && target.url)
        return sourceFromBytes(target.url);
    const own = ownPixels(target);
    if (own instanceof HTMLImageElement)
        await decoded(own);
    if (own && readable(own)) {
        const size = sourceSize(own);
        return { source: own, ...size, release: () => { } };
    }
    const url = target.url;
    // A canvas or a video that cannot be read back has nowhere else to go: it
    // never had an address, so there is no request that would recover it.
    if (!url) {
        throw new Error(own
            ? 'This element is drawn from another origin and cannot be read'
            : 'There is nothing to read from this element');
    }
    try {
        const cors = await loadWithCors(url);
        if (readable(cors)) {
            const size = sourceSize(cors);
            return { source: cors, ...size, release: () => { } };
        }
    }
    catch {
        // Falls through to fetching the bytes.
    }
    return sourceFromBytes(url);
}
