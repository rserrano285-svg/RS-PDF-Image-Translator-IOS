import { editsTag } from './render/edits.js';
/** Roughly the weight of one entry: the patches dominate, the strings do not. */
function weigh(blocks) {
    let bytes = 0;
    for (const block of blocks) {
        bytes += block.translation.length * 2;
        for (const line of block.lines)
            bytes += line.background?.bytes.byteLength ?? 0;
    }
    return bytes;
}
const entries = new Map();
const renders = new Map();
let totalBytes = 0;
let clock = 0;
/** What a size name looks like on the CDNs that have them. */
const SIZE_NAME = /^(thumb|tiny|small|medium|large|orig|original|\d{2,4}x\d{2,4}|\d{2,4})$/i;
/**
 * Query parameters that select a rendition rather than identify the picture,
 * and the values that make each one safe to drop.
 *
 * Twitter serves one photo as ?name=small / medium / large / orig, and React
 * rewrites `src` between them as the layout changes. Keying on the raw URL made
 * every such switch a miss, which is what "it requests again" turned out to be.
 *
 * The list used to be longer, and the extra entries were wrong: `w`, `h`,
 * `crop`, `fit`, `s` and `resize` do not pick a *resolution* of one picture,
 * they pick which part of it, so two crops of one path collided and the second
 * was shown the first one's translation, laid out for a different frame. What
 * stays is what changes how many pixels the same frame has - and each is only
 * dropped when its value looks like that kind of value, since `name` on another
 * CDN can well be a filename.
 */
const RENDITION_PARAMS = {
    name: SIZE_NAME,
    format: /^(jpe?g|png|webp|avif|gif|auto)$/i,
    fm: /^(jpe?g|png|webp|avif|gif|auto)$/i,
    q: /^\d+$/,
    quality: /^\d+$/,
    dpr: /^\d+(\.\d+)?$/,
    auto: /^[a-z,]+$/i,
};
export function normalizeUrl(raw) {
    // data: and blob: URLs are already their own identity and carry no query.
    if (!raw || raw.startsWith('data:') || raw.startsWith('blob:'))
        return raw;
    try {
        const url = new URL(raw, document.baseURI);
        for (const [name, value] of [...url.searchParams]) {
            if (RENDITION_PARAMS[name.toLowerCase()]?.test(value))
                url.searchParams.delete(name);
        }
        url.hash = '';
        const query = url.searchParams.toString();
        return `${url.origin}${url.pathname}${query ? `?${query}` : ''}`;
    }
    catch {
        return raw;
    }
}
/**
 * Whether two sizes are the same frame at different resolutions.
 *
 * Exact equality would defeat the point of normalising: `small` and `orig` are
 * different sizes of one picture. What a response is laid out against is the
 * proportions - its geometry is fractions of the picture - so a different
 * aspect ratio is a different crop and the answer does not apply. Two percent
 * absorbs the rounding a CDN does to the short side.
 */
export function sameShape(a, b) {
    if (!a || !b)
        return true;
    if (!(a.width > 0 && a.height > 0 && b.width > 0 && b.height > 0))
        return true;
    const ratio = a.width / a.height / (b.width / b.height);
    return Math.abs(ratio - 1) <= 0.02;
}
/**
 * What the answer depends on. Render-time settings are deliberately absent:
 * they change how it is drawn, not what came back.
 *
 * Whether a long picture is tiled is here because it is the difference between
 * an answer with the text in it and one without: switching it and translating
 * again has to ask again, not be handed the answer it was switched to replace.
 * The address is all this has, so it cannot know whether *this* picture is a
 * long one and the switch moves every key; an ordinary page then comes back
 * from the store, whose key only moves for a picture that is really tiled.
 */
export function cacheKey(url, settings) {
    const key = [normalizeUrl(url), settings.targetLang, settings.sourceLang, settings.ocrLang];
    if (settings.tileLongImages === 'off')
        key.push('untiled');
    return key.join('\u0000');
}
/**
 * The oldest entry in either map goes, until the two fit one budget together.
 *
 * Each map used to evict against the full limit on its own, so together they
 * could hold twice what the setting said while the comments here claimed one
 * shared budget.
 */
function evict(limit) {
    while (totalBytes > limit && entries.size + renders.size > 1) {
        let oldest = null;
        let oldestUsed = Infinity;
        for (const [key, entry] of entries) {
            if (entry.used < oldestUsed) {
                oldestUsed = entry.used;
                oldest = { map: 'response', key };
            }
        }
        for (const [key, entry] of renders) {
            if (entry.used < oldestUsed) {
                oldestUsed = entry.used;
                oldest = { map: 'render', key };
            }
        }
        if (!oldest)
            break;
        // The entry just written is the newest, so it only comes up when it is the
        // last one standing - which the loop condition already excludes.
        if (oldest.map === 'response') {
            totalBytes -= entries.get(oldest.key)?.bytes ?? 0;
            entries.delete(oldest.key);
        }
        else {
            totalBytes -= renders.get(oldest.key)?.blob.size ?? 0;
            renders.delete(oldest.key);
        }
    }
}
export function getCached(key, settings, size) {
    if (settings.cacheBytes <= 0)
        return null;
    const entry = entries.get(key);
    if (!entry)
        return null;
    // A different frame under the same address is a miss, not a stale hit.
    if (!sameShape(entry.size, size))
        return null;
    entry.used = ++clock;
    return entry.result;
}
export function putCached(key, result, settings, size) {
    const limit = settings.cacheBytes;
    if (limit <= 0)
        return;
    const bytes = weigh(result.blocks);
    // A single oversized page should not evict everything else to land, and then
    // be evicted itself on the next insert.
    if (bytes > limit)
        return;
    const existing = entries.get(key);
    if (existing)
        totalBytes -= existing.bytes;
    entries.set(key, { result, bytes, used: ++clock, size });
    totalBytes += bytes;
    evict(limit);
}
/** A byte no setting value contains, so two fields cannot run together. */
const SEPARATOR = String.fromCharCode(0);
/**
 * Every setting that changes a drawing, named once.
 *
 * This was the other way round - a list of the settings that *cannot* change a
 * drawing - because naming the ones that can went stale the first time: a
 * setting added later was simply not in the list, the cache handed back a
 * picture drawn with the old value, and a line-spacing change did nothing at
 * all, twice over.
 *
 * Splitting `RenderOptions` out of `Settings` is what makes naming them safe.
 * `satisfies` requires every key of the type here and refuses any other, so a
 * field added to it fails the build until it is listed, rather than quietly
 * staying out of the key.
 */
const DRAWN = Object.keys({
    fontFamily: 0,
    fontWeight: 0,
    textColor: 0,
    outlineColor: 0,
    fillColor: 0,
    drawBackground: 0,
    patchPadding: 0,
    maxCanvasSide: 0,
    mangaMinPx: 0,
    verticalText: 0,
    minReadablePx: 0,
    supersample: 0,
    mangaMode: 0,
    mangaBoxGrowth: 0,
    outlineScale: 0,
    eraseMode: 0,
    hullPadding: 0,
    reflowHorizontal: 0,
    bubbleShape: 0,
    fitToBox: 0,
    keepMinSize: 0,
    lineSpacing: 0,
    textAlign: 0,
})
    .sort();
export function renderKey(key, settings, displayedWidth, edits) {
    const parts = [key];
    for (const name of DRAWN)
        parts.push(`${name}=${String(settings[name])}`);
    // Legibility is decided against the displayed size, so a different one is a
    // different picture - bucketed, because a pixel of resize is not.
    parts.push(`w=${Math.round(displayedWidth / 50)}`);
    // A person's corrections are part of the drawing; none adds nothing, so a
    // rendering cached before they existed is still found.
    return parts.join(SEPARATOR) + editsTag(edits);
}
/**
 * A rendered translation, keyed by everything that changes how it looks.
 *
 * Caching the response alone still left the pixels to fetch and the canvas to
 * paint on every toggle - which is the request that showed up in the network
 * panel. Keeping the finished bitmap means a repeat costs nothing at all.
 *
 * The displayed width is bucketed: it decides the readable-text floor, but a
 * few pixels of layout jitter should not throw the cache away.
 */
export function getRender(key, settings, size) {
    if (settings.cacheBytes <= 0)
        return null;
    const entry = renders.get(key);
    if (!entry)
        return null;
    if (!sameShape(entry.size, size))
        return null;
    entry.used = ++clock;
    return entry.blob;
}
export function putRender(key, blob, settings, size) {
    const limit = settings.cacheBytes;
    if (limit <= 0 || blob.size > limit)
        return;
    const existing = renders.get(key);
    if (existing)
        totalBytes -= existing.blob.size;
    renders.set(key, { blob, used: ++clock, size });
    totalBytes += blob.size;
    evict(limit);
}
export function clearCache() {
    const stats = cacheStats();
    entries.clear();
    renders.clear();
    totalBytes = 0;
    return stats;
}
export const cacheStats = () => ({
    entries: entries.size + renders.size,
    bytes: totalBytes,
});
