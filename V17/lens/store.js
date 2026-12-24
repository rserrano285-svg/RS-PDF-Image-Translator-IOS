import { candidate, linesAgree, markBoxes, reusable, sameFrame } from './likeness.js';
import { cleanEdits } from './render/edits.js';
/**
 * What Lens said, kept across reloads.
 *
 * The in-memory cache in `cache.ts` dies with the page, so reopening a chapter
 * re-uploaded every picture and asked the same questions again - bytes to
 * Google, quota, and a wait, for an answer already given. This keeps the
 * *answer* and nothing else: rendering from it is local work measured in
 * milliseconds, so the picture is drawn again here rather than stored.
 *
 * IndexedDB rather than GM storage. The patches are binary and run to megabytes
 * a chapter, which is not what a settings store is for - and GM4 only promises
 * to keep strings anyway. The cost is that it is per-origin: a site gets its own
 * cache, and the same photo on another site is asked about again. That is also
 * a privacy fact worth knowing: what was translated on a site is stored under
 * that site's origin, where the site's own scripts can read it.
 *
 * The budget (`cacheBytes`) is a separate allowance from the in-memory one: that
 * is RAM, this is disk, and each is held to the same number on its own.
 */
const DB_NAME = 'lens-translate';
/**
 * 2: responses are keyed by picture *and* the languages asked for, and recency
 * lives in a store of its own. Version 1 keyed on the picture alone, so
 * translating to a second language overwrote the first, and kept `used` on the
 * records themselves, which meant rewriting a whole answer - megabytes of
 * patches - to say it had been read.
 */
const DB_VERSION = 3;
const RESPONSES = 'responses';
const META = 'meta';
/**
 * 3: the grey copy each answer's picture had, so the same frame at another size
 * finds it (`likeness.ts`). A store of its own because it is read only for the
 * handful of candidates the small records point at, never on an exact hit.
 */
const FACES = 'faces';
const faceBytes = (record) => record.gray.byteLength + record.marks.reduce((sum, mark) => sum + mark.gray.byteLength + 32, 0);
let open = null;
function database() {
    if (open)
        return open;
    open = new Promise((resolve) => {
        let request;
        try {
            request = indexedDB.open(DB_NAME, DB_VERSION);
        }
        catch {
            // Private mode, or a site whose storage is blocked outright.
            resolve(null);
            return;
        }
        request.onupgradeneeded = (event) => {
            const oldVersion = event.oldVersion;
            const db = request.result;
            // What version 1 left is keyed the wrong way round and cannot be migrated
            // into the new key without the languages it was asked in; the worst this
            // costs is asking Lens again. Version 2's is kept: 3 only adds a store.
            if (oldVersion < 2) {
                if (db.objectStoreNames.contains(RESPONSES))
                    db.deleteObjectStore(RESPONSES);
                if (db.objectStoreNames.contains(META))
                    db.deleteObjectStore(META);
            }
            if (!db.objectStoreNames.contains(RESPONSES))
                db.createObjectStore(RESPONSES, { keyPath: 'key' });
            if (!db.objectStoreNames.contains(META)) {
                db.createObjectStore(META, { keyPath: 'key' }).createIndex('used', 'used');
            }
            if (!db.objectStoreNames.contains(FACES))
                db.createObjectStore(FACES, { keyPath: 'key' });
        };
        request.onsuccess = () => {
            const db = request.result;
            // Another tab upgrading would otherwise wait on this one for ever.
            db.onversionchange = () => {
                db.close();
                open = null;
            };
            resolve(db);
        };
        request.onerror = () => resolve(null);
        // A blocked upgrade would hang this promise and every caller with it.
        request.onblocked = () => resolve(null);
    });
    return open;
}
/**
 * Run one transaction over some stores; resolve true once it has committed.
 *
 * Every failure - no database, a thrown request, an abort, a quota error - is
 * `false` rather than an exception, so a page with storage blocked simply has
 * no persistent cache instead of a broken translate button.
 */
function transact(mode, stores, body) {
    return database().then((db) => new Promise((resolve) => {
        if (!db) {
            resolve(false);
            return;
        }
        try {
            const tx = db.transaction(stores, mode);
            tx.oncomplete = () => resolve(true);
            tx.onabort = () => resolve(false);
            tx.onerror = () => resolve(false);
            body(tx);
        }
        catch {
            resolve(false);
        }
    }));
}
/** The languages the answer was given in; a different set is a different answer. */
const languagesOf = (settings) => [settings.targetLang, settings.sourceLang, settings.ocrLang].join('|');
/**
 * The key an answer is stored under.
 *
 * Both halves matter. The picture alone was the key once, and asking for a
 * second target language replaced the first answer instead of sitting beside it.
 */
export const entryKey = (hash, settings) => `${hash}\u0000${languagesOf(settings)}`;
/** Roughly the weight of an answer: the inpainted patches, and little else. */
function weigh(result) {
    let bytes = 0;
    for (const block of result.blocks) {
        bytes += block.translation.length * 2;
        for (const line of block.lines)
            bytes += line.background?.bytes.byteLength ?? 0;
    }
    return bytes;
}
/**
 * How long a read is remembered as recent before another is worth writing.
 *
 * Recency only has to rank entries against each other, and a page being read
 * touches the same few over and over; once a minute is as good as every time.
 */
const TOUCH_INTERVAL_MS = 60000;
const lastTouched = new Map();
async function readEntry(key) {
    let entry;
    await transact('readonly', [RESPONSES], (tx) => {
        const request = tx.objectStore(RESPONSES).get(key);
        request.onsuccess = () => {
            entry = request.result;
        };
    });
    return entry;
}
/**
 * Which stored entry each answer in memory came from or went to, so an edit
 * made to it later is written back to the same record - including when the
 * answer was found by likeness, under another picture's key, which is what
 * lets a correction made on a thumbnail follow it to the original.
 */
const keyOfResult = new WeakMap();
/** The question an answer is to, beyond the picture: languages and tiling. */
const askOf = (settings, tag) => `${languagesOf(settings)}\u0000${tag}`;
/**
 * The small records that can be matched by likeness, held in memory.
 *
 * Read once and then kept by appending what this tab writes; forgotten after a
 * minute, because other tabs write to the same database.
 */
let nearIndex = null;
let nearRead = 0;
const NEAR_TTL_MS = 60000;
async function nearCandidates() {
    if (!nearIndex || Date.now() - nearRead > NEAR_TTL_MS) {
        nearIndex = (await stored()).filter((meta) => meta.near);
        nearRead = Date.now();
    }
    return nearIndex;
}
/** At most this many faces are read for one lookup; candidates are rare to begin with. */
const NEAR_READS = 4;
async function findNear(near, settings) {
    const ask = askOf(settings, near.tag);
    const found = (await nearCandidates())
        .filter((meta) => meta.near.ask === ask && reusable(meta.near.size, near.size) && candidate(near.face, meta.near))
        // The most detailed answer first: it is the best one to draw from.
        .sort((a, b) => b.near.size - a.near.size)
        .slice(0, NEAR_READS);
    for (const meta of found) {
        let record;
        await transact('readonly', [FACES], (tx) => {
            const request = tx.objectStore(FACES).get(meta.key);
            request.onsuccess = () => {
                record = request.result;
            };
        });
        if (!record?.gray || !record.marks?.length)
            continue;
        if (!sameFrame(near.face, { gray: record.gray, coarse: meta.near.coarse, aspect: meta.near.aspect }))
            continue;
        // The picture agrees; now the text has to, line by line, where it was read.
        const strips = near.sample(record.marks.map((mark) => mark.box));
        const smaller = record.width * record.height < near.width * near.height
            ? { width: record.width, height: record.height }
            : { width: near.width, height: near.height };
        if (linesAgree(record.marks, strips, smaller))
            return meta.key;
    }
    return null;
}
/**
 * The answer for this picture, if one was kept.
 *
 * Exactly first - same pixels, same size. Then, given `near`, the same frame at
 * another size: a thumbnail answered yesterday and the original opened today.
 */
export async function getStored(hash, settings, near) {
    if (!hash || !settings.persistCache)
        return null;
    let key = entryKey(hash, settings);
    let entry = await readEntry(key);
    if (!entry && near) {
        const other = await findNear(near, settings);
        if (other) {
            key = other;
            entry = await readEntry(key);
        }
    }
    if (!entry)
        return null;
    // Storage is the site's; what comes back is checked like an imported file.
    const edits = cleanEdits(entry.result.edits, entry.result.blocks?.length ?? 0);
    if (edits)
        entry.result.edits = edits;
    else
        delete entry.result.edits;
    keyOfResult.set(entry.result, key);
    // Touch it, so eviction takes the ones nobody comes back to. Only the small
    // record is rewritten, and nothing waits on it: the answer is in hand.
    const now = Date.now();
    if (now - (lastTouched.get(key) ?? 0) >= TOUCH_INTERVAL_MS) {
        lastTouched.set(key, now);
        const meta = { key, used: now, bytes: entry.bytes };
        void transact('readwrite', [META], (tx) => {
            tx.objectStore(META).put(meta);
        });
    }
    return entry.result;
}
/**
 * What the stored bytes add up to, when it is known.
 *
 * Counted once from the small records and then kept by arithmetic, so a write
 * does not have to re-read the store to find out whether it is over budget. It
 * is forgotten now and then, because another tab writes to the same database.
 */
let total = null;
let writesSinceCount = 0;
const RECOUNT_EVERY = 50;
async function stored() {
    let all = [];
    await transact('readonly', [META], (tx) => {
        const request = tx.objectStore(META).getAll();
        request.onsuccess = () => {
            all = request.result;
        };
    });
    return all;
}
/** The disk allowance: its own when one is set, otherwise the memory one's size. */
const budgetOf = (settings) => settings.storeBytes ?? settings.cacheBytes;
export async function putStored(hash, result, settings, near) {
    const budget = budgetOf(settings);
    if (!hash || !settings.persistCache || budget <= 0)
        return;
    // Only an answer with lines in it can be checked by its lines, so only that
    // kind is found by likeness; an empty one is still found exactly.
    let face = null;
    if (near) {
        const boxes = markBoxes(result.ocr);
        const strips = boxes.length ? near.sample(boxes) : [];
        if (strips.length === boxes.length && boxes.length) {
            face = {
                key: '',
                gray: near.face.gray,
                width: near.width,
                height: near.height,
                marks: boxes.map((box, i) => ({ box, gray: strips[i] })),
            };
        }
    }
    const bytes = weigh(result) + (face ? faceBytes(face) : 0);
    // As in memory: one oversized page should not evict everything else to land.
    if (bytes > budget)
        return;
    const key = entryKey(hash, settings);
    const now = Date.now();
    const entry = { key, hash, languages: languagesOf(settings), result, bytes };
    let delta = bytes;
    const meta = { key, used: now, bytes };
    if (near && face) {
        meta.near = {
            ask: askOf(settings, near.tag),
            aspect: near.face.aspect,
            coarse: near.face.coarse,
            size: near.size,
        };
    }
    const written = await transact('readwrite', [RESPONSES, META, FACES], (tx) => {
        const metas = tx.objectStore(META);
        const previous = metas.get(key);
        previous.onsuccess = () => {
            // Replacing an entry replaces its weight, not adds to it.
            delta = bytes - (previous.result?.bytes ?? 0);
            tx.objectStore(RESPONSES).put(entry);
            metas.put(meta);
            if (face)
                tx.objectStore(FACES).put({ ...face, key });
            else
                tx.objectStore(FACES).delete(key);
        };
    });
    if (!written)
        return;
    keyOfResult.set(result, key);
    if (nearIndex)
        nearIndex = [...nearIndex.filter((m) => m.key !== key), ...(meta.near ? [meta] : [])];
    lastTouched.set(key, now);
    writesSinceCount += 1;
    if (writesSinceCount >= RECOUNT_EVERY)
        total = null;
    if (total !== null)
        total += delta;
    await evict(budget);
}
/**
 * Keep the store under its budget, oldest use first.
 *
 * Counted rather than trusted to the quota: a browser that runs out evicts the
 * whole origin at once, which would take the settings of a site along with it.
 *
 * Walks the `used` index with a cursor and deletes as it goes, so what is read
 * is exactly the entries that go and the answers themselves are never loaded.
 */
async function evict(budget) {
    if (total === null) {
        total = (await stored()).reduce((sum, meta) => sum + meta.bytes, 0);
        writesSinceCount = 0;
    }
    if (total <= budget)
        return;
    let remaining = total;
    const done = await transact('readwrite', [RESPONSES, META, FACES], (tx) => {
        const metas = tx.objectStore(META);
        const responses = tx.objectStore(RESPONSES);
        const faces = tx.objectStore(FACES);
        const cursor = metas.index('used').openCursor();
        cursor.onsuccess = () => {
            const at = cursor.result;
            if (!at || remaining <= budget)
                return;
            const meta = at.value;
            remaining -= meta.bytes;
            responses.delete(meta.key);
            faces.delete(meta.key);
            lastTouched.delete(meta.key);
            at.delete();
            at.continue();
        };
    });
    // A transaction that did not commit deleted nothing, so the count is unknown
    // again rather than wrong.
    total = done ? remaining : null;
    nearIndex = null;
}
/**
 * Write an answer's edits back to the record it came from.
 *
 * The whole record is rewritten, patches and all; an edit is rare enough for
 * that, and it keeps the edits inside the answer, where every path that finds
 * an answer finds them too. False when the answer was never stored - storage
 * off, too big, or blocked - and the edits then live as long as the page.
 */
export async function putEdits(result) {
    const key = keyOfResult.get(result);
    if (!key)
        return false;
    const entry = await readEntry(key);
    if (!entry)
        return false;
    if (result.edits)
        entry.result.edits = result.edits;
    else
        delete entry.result.edits;
    return transact('readwrite', [RESPONSES], (tx) => {
        tx.objectStore(RESPONSES).put(entry);
    });
}
export async function clearStored() {
    await transact('readwrite', [RESPONSES, META, FACES], (tx) => {
        tx.objectStore(RESPONSES).clear();
        tx.objectStore(META).clear();
        tx.objectStore(FACES).clear();
    });
    lastTouched.clear();
    nearIndex = null;
    total = 0;
    writesSinceCount = 0;
}
export async function storedStats() {
    const all = await stored();
    return { entries: all.length, bytes: all.reduce((sum, meta) => sum + meta.bytes, 0) };
}
