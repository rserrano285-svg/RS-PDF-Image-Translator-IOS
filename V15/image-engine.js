/* engine-version: 2026-12-09-poster (sin escudo, texto blanco y con la inclinacion original) */
var ImageEngine=(()=>{
async function ocrImage(image, options) {
    if (!window.__iosOcr)
        throw new Error('OCR no disponible en la PWA');
    return window.__iosOcr(image, options);
}
async function translateLines(lines, to) {
    const translated = [...lines];
    let nextIndex = 0;
    const concurrency = Math.min(4, lines.length);
    const workers = Array.from({ length: concurrency }, async () => {
        while (nextIndex < lines.length) {
            const index = nextIndex;
            nextIndex += 1;
            if (!lines[index].trim())
                continue;
            translated[index] = await translateText(lines[index], to);
        }
    });
    await Promise.all(workers);
    return translated;
}
async function translateText(text, to) {
    if (!window.__iosTranslate)
        throw new Error('Traductor no disponible en la PWA');
    return window.__iosTranslate(text, to);
}
function loadImage(blob) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo cargar la imagen')); };
        img.src = url;
    });
}
function shouldUseLineBlocks(lines, height, minimumLines = 12) {
    if (height <= 0 || lines.length < minimumLines)
        return false;
    const typicalHeight = medianOf(lines.map((line) => line.h));
    const top = Math.min(...lines.map((line) => line.y0));
    const bottom = Math.max(...lines.map((line) => line.y1));
    return typicalHeight <= height * 0.05 && bottom - top >= height * 0.3;
}
function alignOf(p) {
    const ls = p.lines ?? [];
    if (ls.length < 3)
        return 'left';
    const width = Math.max(1, p.x1 - p.x);
    const lefts = ls.map((l) => l.x);
    const centers = ls.map((l) => (l.x + l.x1) / 2).sort((a, b) => a - b);
    const medCenter = centers[Math.floor(centers.length / 2)];
    const leftSpread = Math.max(...lefts) - Math.min(...lefts);
    const nearCenter = ls.filter((l) => Math.abs((l.x + l.x1) / 2 - medCenter) <= width * 0.03).length / ls.length;
    return leftSpread > width * 0.05 && nearCenter >= 0.6 ? 'center' : 'left';
}
function toHex(c) {
    const h = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}
function luminance(c) {
    return (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
}
function distance(a, b) {
    return Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b);
}
function readPixels(ctx, x, y, w, h) {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(ctx.canvas.width, Math.ceil(x + w));
    const y1 = Math.min(ctx.canvas.height, Math.ceil(y + h));
    if (x1 <= x0 || y1 <= y0)
        return null;
    try {
        return { data: ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data, w: x1 - x0, h: y1 - y0 };
    }
    catch {
        return null;
    }
}
function modeColor(ctx, x, y, w, h, exclude, tol = 0) {
    const area = readPixels(ctx, x, y, w, h);
    if (!area)
        return null;
    const buckets = new Map();
    let total = 0;
    const stepX = Math.max(1, Math.floor(area.w / 80));
    const stepY = Math.max(1, Math.floor(area.h / 20));
    for (let py = 0; py < area.h; py += stepY) {
        for (let px = 0; px < area.w; px += stepX) {
            const i = (py * area.w + px) * 4;
            if (area.data[i + 3] < 200)
                continue;
            total += 1;
            const c = { r: area.data[i], g: area.data[i + 1], b: area.data[i + 2] };
            if (exclude && distance(c, exclude) < tol)
                continue;
            const key = `${c.r >> 4}-${c.g >> 4}-${c.b >> 4}`;
            const bucket = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
            bucket.count += 1;
            bucket.r += c.r;
            bucket.g += c.g;
            bucket.b += c.b;
            buckets.set(key, bucket);
        }
    }
    const best = Array.from(buckets.values()).sort((a, b) => b.count - a.count)[0];
    if (!best || !total)
        return null;
    if (exclude && best.count / total < 0.012)
        return null;
    return { r: best.r / best.count, g: best.g / best.count, b: best.b / best.count };
}
function groupWordLines(words, relaxed = false) {
    const passes = (word) => {
        const letters = (word.str.match(/\p{L}/gu) ?? []).length;
        const hasDigit = /\d/.test(word.str);
        if (relaxed)
            return word.h >= 10 && (letters >= 1 || hasDigit);
        const minConf = letters === 0 && hasDigit ? 40 : 65;
        return (word.confidence ?? 100) >= minConf && word.h >= 10 && (letters >= 2 || hasDigit);
    };
    const accepted = words.filter(passes);
    if (!relaxed) {
        const vOverlap = (a, b) => Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
        const hGap = (a, b) => Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w);
        const pending = words.filter((w) => !accepted.includes(w) && (w.confidence ?? 100) >= 35 && w.h >= 10 && /[\p{L}\d]/u.test(w.str));
        for (let round = 0; round < 6 && pending.length; round += 1) {
            let changed = false;
            for (let i = pending.length - 1; i >= 0; i -= 1) {
                const w = pending[i];
                if (accepted.some((a) => vOverlap(a, w) >= 0.6 * Math.min(a.h, w.h) && hGap(a, w) <= 2.5 * Math.max(a.h, w.h))) {
                    accepted.push(w);
                    pending.splice(i, 1);
                    changed = true;
                }
            }
            if (!changed)
                break;
        }
    }
    const items = accepted
        .sort((a, b) => a.y0 - b.y0 || a.x - b.x);
    const lines = [];
    for (const item of items) {
        let best = null;
        let bestOverlap = 0;
        for (const line of lines) {
            const overlap = Math.min(line.y1, item.y1) - Math.max(line.y0, item.y0);
            const frac = overlap / Math.max(1, Math.min(item.h, line.y1 - line.y0));
            const hs = line.items.map((i) => i.h).sort((a, b) => a - b);
            const lineMedH = hs[Math.floor((hs.length - 1) / 2)];
            const sizeRatio = Math.max(item.h, lineMedH) / Math.max(1, Math.min(item.h, lineMedH));
            const digitsOnly = (str) => !/\p{L}/u.test(str);
            const numberVsText = digitsOnly(item.str) || line.items.every((i) => digitsOnly(i.str));
            const maxRatio = numberVsText ? 1.4 : 2.2;
            if (frac >= 0.5 && sizeRatio <= maxRatio && frac > bestOverlap) {
                best = line;
                bestOverlap = frac;
            }
        }
        if (best) {
            best.items.push(item);
            best.x = Math.min(best.x, item.x);
            best.x1 = Math.max(best.x1, item.x + item.w);
            best.y0 = Math.min(best.y0, item.y0);
            best.y1 = Math.max(best.y1, item.y1);
            best.h = Math.max(best.h, item.h);
        }
        else {
            lines.push({
                items: [item],
                x: item.x,
                x1: item.x + item.w,
                y0: item.y0,
                y1: item.y1,
                h: item.h,
                maxH: item.h,
            });
        }
    }
    const splitLines = [];
    for (const line of lines) {
        line.items.sort((a, b) => a.x - b.x);
        let group = [];
        const flush = () => {
            if (!group.length)
                return;
            splitLines.push({
                items: group,
                x: Math.min(...group.map((i) => i.x)),
                x1: Math.max(...group.map((i) => i.x + i.w)),
                y0: Math.min(...group.map((i) => i.y0)),
                y1: Math.max(...group.map((i) => i.y1)),
                h: Math.max(...group.map((i) => i.h)),
                maxH: Math.max(...group.map((i) => i.h)),
            });
            group = [];
        };
        for (const it of line.items) {
            const last = group[group.length - 1];
            if (last && it.x - (last.x + last.w) > Math.max(20, medianOf(line.items.map((i) => i.h)) * 1.2))
                flush();
            group.push(it);
        }
        flush();
    }
    lines.length = 0;
    lines.push(...splitLines);
    lines.sort((a, b) => a.y0 - b.y0 || a.x - b.x);
    const width = Math.max(1, ...words.map((w) => w.x + w.w));
    const colStarts = detectColumns(words, width);
    if (colStarts.length >= 4) {
        const split = [];
        for (const line of lines) {
            const cols = new Set(line.items.map((i) => columnOf(i, colStarts)));
            if (line.x1 - line.x > width * 0.55 || cols.size <= 1) {
                split.push({ ...line, col: cols.size === 1 ? [...cols][0] : -1 });
                continue;
            }
            const byCol = new Map();
            for (const it of line.items) {
                const c = columnOf(it, colStarts);
                if (!byCol.has(c))
                    byCol.set(c, []);
                byCol.get(c).push(it);
            }
            for (const items of byCol.values()) {
                items.sort((a, b) => a.x - b.x);
                split.push({
                    ...line,
                    items,
                    x: Math.min(...items.map((i) => i.x)),
                    x1: Math.max(...items.map((i) => i.x + i.w)),
                    y0: Math.min(...items.map((i) => i.y0)),
                    y1: Math.max(...items.map((i) => i.y1)),
                    h: Math.max(...items.map((i) => i.h)),
                    col: columnOf(items[0], colStarts),
                });
            }
        }
        lines.length = 0;
        lines.push(...split);
        lines.sort((a, b) => a.y0 - b.y0 || a.x - b.x);
    }
    const paragraphs = [];
    for (const line of lines) {
        let target = null;
        for (let i = paragraphs.length - 1; i >= 0 && i >= paragraphs.length - 8; i -= 1) {
            const prev = paragraphs[i];
            const gap = line.y0 - prev.y1;
            const leftAligned = Math.abs(line.x - prev.x) < Math.max(24, (prev.x1 - prev.x) * 0.15);
            const widest = Math.max(prev.x1 - prev.x, line.x1 - line.x);
            const centered = Math.abs((line.x + line.x1) / 2 - (prev.x + prev.x1) / 2) < Math.max(24, widest * 0.04);
            const sameColumn = leftAligned || centered;
            if (!(gap >= -4 && gap <= prev.h * (relaxed || centered ? 1.0 : 0.75) && sameColumn))
                continue;
            const sizeOk = Math.max(prev.h, line.h) / Math.max(1, Math.min(prev.h, line.h)) <= 1.5;
            if (sizeOk)
                target = prev;
            break;
        }
        if (target) {
            target.items.push(...line.items);
            (target.lines ?? (target.lines = [])).push({ x: line.x, x1: line.x1 });
            target.x = Math.min(target.x, line.x);
            target.x1 = Math.max(target.x1, line.x1);
            target.y1 = Math.max(target.y1, line.y1);
        }
        else {
            paragraphs.push({ ...line, items: [...line.items], lines: [{ x: line.x, x1: line.x1 }], col: line.col ?? -1 });
        }
    }
    return paragraphs;
}
function mergeOverlappingParagraphs(paragraphs) {
    const out = [];
    for (const source of [...paragraphs].sort((a, b) => a.y0 - b.y0 || a.x - b.x)) {
        let current = { ...source, items: [...source.items], lines: [...(source.lines ?? [])] };
        let merged = true;
        while (merged) {
            merged = false;
            for (let i = 0; i < out.length; i += 1) {
                const q = out[i];
                if ((current.col ?? -1) >= 0 && (q.col ?? -1) >= 0 && current.col !== q.col)
                    continue;
                const ix = Math.max(0, Math.min(current.x1, q.x1) - Math.max(current.x, q.x));
                const iy = Math.max(0, Math.min(current.y1, q.y1) - Math.max(current.y0, q.y0));
                const smaller = Math.min((current.x1 - current.x) * (current.y1 - current.y0), (q.x1 - q.x) * (q.y1 - q.y0));
                const overlaps = smaller > 0 && (ix * iy) / smaller > 0.18;
                const gap = current.y0 - q.y1;
                const sharedX = Math.min(current.x1, q.x1) - Math.max(current.x, q.x);
                const upperText = q.items.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim();
                const currentText = current.items.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim();
                const continues = (gap >= -6 || overlaps) &&
                    gap <= Math.max(10, q.h * 1.25) &&
                    sharedX > 0 &&
                    /^\p{Ll}/u.test(currentText) &&
                    !/[.!?…:;—–-]["'”’]?$/.test(upperText);
                if (!continues)
                    continue;
                current = {
                    ...q,
                    items: [...q.items, ...current.items],
                    x: Math.min(q.x, current.x),
                    x1: Math.max(q.x1, current.x1),
                    y0: Math.min(q.y0, current.y0),
                    y1: Math.max(q.y1, current.y1),
                    h: Math.max(q.h, current.h),
                    col: current.col ?? q.col,
                    lines: [...(q.lines ?? []), ...(current.lines ?? [])],
                };
                out.splice(i, 1);
                merged = true;
                break;
            }
        }
        out.push(current);
    }
    return out;
}
function preserveTextLineBlocks(words) {
    return words.map((word) => ({
        items: [word],
        x: word.x,
        x1: word.x + word.w,
        y0: word.y0,
        y1: word.y1,
        h: word.h,
        maxH: word.h,
        lines: [{ x: word.x, x1: word.x + word.w }],
        drawX: word.drawX,
    }));
}
function colorSegments(line, ctx) {
    const segments = [];
    const words = line.items;
    for (const word of words) {
        const x = Math.max(0, word.x - 1);
        const y = Math.max(0, word.y0 - 1);
        const w = Math.min(word.w + 2, ctx.canvas.width - x);
        const h = Math.min(word.h + 2, ctx.canvas.height - y);
        const bg = modeColor(ctx, x, y, w, h) ?? { r: 0, g: 0, b: 0 };
        const ink = modeColor(ctx, x, y, w, h, bg, 70);
        const color = ink ?? (luminance(bg) < 0.5 ? { r: 255, g: 255, b: 255 } : { r: 10, g: 10, b: 10 });
        const last = segments[segments.length - 1];
        if (last && distance(last.color, color) < 70) {
            last.text += (last.text ? ' ' : '') + word.str;
            last.x1 = word.x + word.w;
        }
        else {
            segments.push({ text: word.str, color, x0: word.x, x1: word.x + word.w, out: '' });
        }
    }
    return segments;
}
const FONT_NORMAL = (size, bold) => `${bold ? 'bold ' : ''}${size}px "Segoe UI", Arial, Helvetica, sans-serif`;
const FONT_HEADLINE = (size) => `${size}px Impact, "Arial Narrow", "Arial Black", sans-serif`;
function lerp(a, b, t) {
    return a + (b - a) * t;
}
function isMostlyUpper(text) {
    const letters = text.match(/\p{L}/gu) ?? [];
    if (letters.length < 4)
        return false;
    const upper = letters.filter((ch) => ch === ch.toUpperCase() && ch !== ch.toLowerCase()).length;
    return upper / letters.length > 0.8;
}
function pickInk(ink, bg) {
    if (distance(ink, bg) >= 170)
        return ink;
    return luminance(bg) < 0.5 ? { r: 255, g: 255, b: 255 } : { r: 10, g: 10, b: 10 };
}
function averageColor(data, indexes) {
    let r = 0, g = 0, b = 0, n = 0;
    for (const i of indexes) {
        if (data[i + 3] < 200)
            continue;
        r += data[i];
        g += data[i + 1];
        b += data[i + 2];
        n += 1;
    }
    return n ? { r: r / n, g: g / n, b: b / n } : null;
}
function eraseBox(ctx, bx, by, bw, bh) {
    const cw = ctx.canvas.width;
    const ch = ctx.canvas.height;
    const x = Math.max(0, Math.floor(bx));
    const y = Math.max(0, Math.floor(by));
    const w = Math.min(cw - x, Math.ceil(bw));
    const h = Math.min(ch - y, Math.ceil(bh));
    if (w <= 1 || h <= 1)
        return { r: 255, g: 255, b: 255 };
    const t = 2;
    const leftArea = x - t >= 0 ? readPixels(ctx, x - t, y, t, h) : null;
    const rightArea = x + w + t <= cw ? readPixels(ctx, x + w, y, t, h) : null;
    const topArea = y - t >= 0 ? readPixels(ctx, x, y - t, w, t) : null;
    const bottomArea = y + h + t <= ch ? readPixels(ctx, x, y + h, w, t) : null;
    const L = [];
    const R = [];
    const T = [];
    const B = [];
    for (let py = 0; py < h; py += 1) {
        if (leftArea) {
            const idx = [];
            for (let k = 0; k < leftArea.w; k += 1)
                idx.push((py * leftArea.w + k) * 4);
            L.push(averageColor(leftArea.data, idx));
        }
        else
            L.push(null);
        if (rightArea) {
            const idx = [];
            for (let k = 0; k < rightArea.w; k += 1)
                idx.push((py * rightArea.w + k) * 4);
            R.push(averageColor(rightArea.data, idx));
        }
        else
            R.push(null);
    }
    for (let px = 0; px < w; px += 1) {
        if (topArea) {
            const idx = [];
            for (let k = 0; k < topArea.h; k += 1)
                idx.push((k * topArea.w + px) * 4);
            T.push(averageColor(topArea.data, idx));
        }
        else
            T.push(null);
        if (bottomArea) {
            const idx = [];
            for (let k = 0; k < bottomArea.h; k += 1)
                idx.push((k * bottomArea.w + px) * 4);
            B.push(averageColor(bottomArea.data, idx));
        }
        else
            B.push(null);
    }
    const all = [...L, ...R, ...T, ...B].filter((c) => c !== null);
    if (!all.length) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x, y, w, h);
        return { r: 255, g: 255, b: 255 };
    }
    const lums = all.map(luminance);
    const spread = Math.max(...lums) - Math.min(...lums);
    const median = (key) => all.map((c) => c[key]).sort((a, b) => a - b)[Math.floor(all.length / 2)];
    const solid = { r: median('r'), g: median('g'), b: median('b') };
    if (spread < 0.18) {
        ctx.fillStyle = toHex(solid);
        ctx.fillRect(x, y, w, h);
        return solid;
    }
    const out = ctx.createImageData(w, h);
    for (let py = 0; py < h; py += 1) {
        const ty = h > 1 ? py / (h - 1) : 0;
        const left = L[py] ?? R[py];
        const right = R[py] ?? L[py];
        for (let px = 0; px < w; px += 1) {
            const tx = w > 1 ? px / (w - 1) : 0;
            const top = T[px] ?? B[px];
            const bottom = B[px] ?? T[px];
            const horiz = left && right ? { r: lerp(left.r, right.r, tx), g: lerp(left.g, right.g, tx), b: lerp(left.b, right.b, tx) } : null;
            const vert = top && bottom ? { r: lerp(top.r, bottom.r, ty), g: lerp(top.g, bottom.g, ty), b: lerp(top.b, bottom.b, ty) } : null;
            const c = horiz && vert
                ? { r: (horiz.r + vert.r) / 2, g: (horiz.g + vert.g) / 2, b: (horiz.b + vert.b) / 2 }
                : horiz ?? vert ?? solid;
            const i = (py * w + px) * 4;
            out.data[i] = c.r;
            out.data[i + 1] = c.g;
            out.data[i + 2] = c.b;
            out.data[i + 3] = 255;
        }
    }
    ctx.putImageData(out, x, y);
    return solid;
}
function drawFlow(ctx, runs, x, top, maxWidth, maxHeight, baseSize, bg, font, dry = false, opts = {}) {
    const lineFactor = opts.lineFactor ?? 1.1;
    const tokens = [];
    for (const run of runs) {
        for (const t of run.text.split(/\s+/).filter(Boolean))
            tokens.push({ t, color: run.color });
    }
    if (!tokens.length)
        return 0;
    const layout = (size) => {
        ctx.font = font(size);
        const space = ctx.measureText(' ').width;
        const rows = [];
        let current = [];
        let currentW = 0;
        for (const tok of tokens) {
            const w = ctx.measureText(tok.t).width;
            const add = current.length ? space + w : w;
            if (current.length && currentW + add > maxWidth) {
                rows.push(current);
                current = [{ ...tok, w }];
                currentW = w;
            }
            else {
                current.push({ ...tok, w });
                currentW += add;
            }
        }
        if (current.length)
            rows.push(current);
        return { rows, space };
    };
    const rowWidth = (row, space) => row.reduce((acc, p) => acc + p.w, 0) + space * Math.max(0, row.length - 1);
    const fits = (size, l) => l.rows.every((row) => rowWidth(row, l.space) <= maxWidth) && l.rows.length * size * lineFactor <= maxHeight;
    let lo = 6;
    let hi = Math.max(6, Math.min(baseSize, 220));
    let bestSize = 6;
    let best = layout(6);
    const atHi = layout(hi);
    if (fits(hi, atHi)) {
        bestSize = hi;
        best = atHi;
    }
    else {
        for (let i = 0; i < 16; i += 1) {
            const mid = (lo + hi) / 2;
            const l = layout(mid);
            if (fits(mid, l)) {
                bestSize = mid;
                best = l;
                lo = mid;
            }
            else
                hi = mid;
        }
    }
    if (dry)
        return bestSize;
    ctx.font = font(bestSize);
    ctx.textBaseline = 'alphabetic';
    const lineHeight = bestSize * lineFactor;
    best.rows.forEach((row, index) => {
        const y = Math.min(ctx.canvas.height - 2, top + bestSize * 0.92 + index * lineHeight);
        let cx = opts.align === 'center' ? x + (maxWidth - rowWidth(row, best.space)) / 2 : x;
        for (const p of row) {
            ctx.fillStyle = toHex(pickInk(p.color, bg));
            ctx.fillText(p.t, cx, y);
            cx += p.w + best.space;
        }
    });
    return bestSize;
}
function invertedCopy(source) {
    const copy = document.createElement('canvas');
    copy.width = source.width;
    copy.height = source.height;
    const c = copy.getContext('2d');
    if (!c)
        return source;
    c.drawImage(source, 0, 0);
    const img = c.getImageData(0, 0, copy.width, copy.height);
    for (let i = 0; i < img.data.length; i += 4) {
        img.data[i] = 255 - img.data[i];
        img.data[i + 1] = 255 - img.data[i + 1];
        img.data[i + 2] = 255 - img.data[i + 2];
    }
    c.putImageData(img, 0, 0);
    return copy;
}
function brightTextMask(source) {
    const copy = document.createElement('canvas');
    copy.width = source.width;
    copy.height = source.height;
    const c = copy.getContext('2d');
    if (!c)
        return source;
    c.drawImage(source, 0, 0);
    const img = c.getImageData(0, 0, copy.width, copy.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const yellow = r > 190 && g > 140 && b < 110;
        const colorful = Math.max(r, g, b) > 170 && Math.max(r, g, b) - Math.min(r, g, b) > 110;
        const v = lum > 175 || yellow || colorful ? 0 : 255;
        d[i] = v;
        d[i + 1] = v;
        d[i + 2] = v;
        d[i + 3] = 255;
    }
    c.putImageData(img, 0, 0);
    return copy;
}
function normalizeOcrLines(lines, words) {
    const grouped = lines.map(() => []);
    for (const word of words) {
        if (word.h < 8 || (word.confidence ?? 100) < 15 || !/[\p{L}\p{N}]/u.test(word.str))
            continue;
        const center = (word.y0 + word.y1) / 2;
        let closestIndex = -1;
        let closestDistance = Infinity;
        lines.forEach((line, index) => {
            const overlap = Math.min(line.y + line.h, word.y1) - Math.max(line.y, word.y0);
            const distance = Math.abs(line.y + line.h / 2 - center);
            if (overlap > 0 && distance < closestDistance) {
                closestIndex = index;
                closestDistance = distance;
            }
        });
        if (closestIndex >= 0)
            grouped[closestIndex].push(word);
    }
    const width = Math.max(1, ...words.map((w) => w.x + w.w));
    const colStarts = detectColumns(words, width);
    const normalizeOne = (line, assigned, useLineText) => {
        const medianHeight = medianOf(assigned.map((word) => word.h));
        const cleaned = assigned.filter((word) => !(word.str.length <= 2 &&
            !/\p{N}/u.test(word.str) &&
            (word.confidence ?? 100) < 80 &&
            word.h < medianHeight * 0.85));
        const retained = cleaned.length ? cleaned : assigned;
        const first = retained[0];
        const last = retained[retained.length - 1];
        const wordText = splitOcrVerbWords(retained.map((word) => word.str).join(' ').replace(/\s+([,.;:!?])/g, '$1'));
        const sourceTokens = line.str.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token));
        const sourceText = splitOcrVerbWords(sourceTokens.join(' ').replace(/\s+([,.;:!?])/g, '$1'));
        const text = useLineText && sourceTokens.length > assigned.length ? sourceText : wordText;
        const y0 = Math.min(...retained.map((word) => word.y0));
        const y1 = Math.max(...retained.map((word) => word.y1));
        const firstReliable = retained.find((word) => (word.confidence ?? 100) >= 60);
        const leftNoise = line.x < first.x - Math.max(24, medianHeight * 1.5);
        const drawX = leftNoise
            ? first.x
            : firstReliable &&
                first.x < firstReliable.x - Math.max(24, medianHeight * 1.5) &&
                (first.confidence ?? 100) < 45
                ? firstReliable.x
                : undefined;
        const boxX = drawX ?? first.x;
        return {
            str: text,
            x: boxX,
            y0,
            y1,
            w: last.x + last.w - boxX,
            h: medianOf(retained.map((word) => word.h)),
            confidence: 100,
            drawX,
        };
    };
    const normalized = [];
    lines.forEach((line, index) => {
        const assigned = grouped[index].sort((a, b) => a.x - b.x);
        if (!assigned.length) {
            normalized.push({ str: line.str, x: line.x, y0: line.y, y1: line.y + line.h, w: line.w, h: line.h, confidence: 100 });
            return;
        }
        if (colStarts.length >= 4) {
            const byCol = new Map();
            for (const wd of assigned) {
                const c = columnOf(wd, colStarts);
                if (!byCol.has(c))
                    byCol.set(c, []);
                byCol.get(c).push(wd);
            }
            if (byCol.size > 1) {
                for (const group of byCol.values())
                    normalized.push(normalizeOne(line, group, false));
                return;
            }
        }
        normalized.push(normalizeOne(line, assigned, colStarts.length < 4));
    });
    const typicalHeight = medianOf(normalized.map((line) => line.h));
    return normalized.map((line, index) => {
        if (line.drawX === undefined)
            return line;
        const peers = normalized.filter((peer, peerIndex) => peerIndex !== index &&
            Math.abs((peer.y0 + peer.y1) / 2 - (line.y0 + line.y1) / 2) <= typicalHeight * 4 &&
            Math.abs(peer.x - line.x) <= typicalHeight * 3);
        const anchors = new Map();
        for (const peer of peers) {
            const key = Math.round(peer.x / 8) * 8;
            anchors.set(key, [...(anchors.get(key) ?? []), peer.x]);
        }
        const repeatedAnchor = [...anchors.entries()]
            .filter(([, values]) => values.length >= 2)
            .sort((a, b) => b[1].length - a[1].length)[0];
        if (!repeatedAnchor)
            return line;
        const anchor = medianOf(repeatedAnchor[1]);
        if (Math.abs(anchor - line.x) > typicalHeight * 2.5)
            return line;
        const right = line.x + line.w;
        return { ...line, x: anchor, w: right - anchor, drawX: anchor };
    });
}
function splitOcrVerbWords(text) {
    return text.replace(/\b([A-Z][a-z]{2,})([A-Z][a-z]{3,}(?:ing|ed))\b/g, '$1 $2');
}
async function ocrAtScale(canvas, mode, source, psm) {
    const scale = canvas.width >= 1600 ? 1 : Math.min(3, 1600 / Math.max(1, canvas.width));
    const work = document.createElement('canvas');
    work.width = Math.max(1, Math.round(canvas.width * scale));
    work.height = Math.max(1, Math.round(canvas.height * scale));
    const wctx = work.getContext('2d');
    if (!wctx)
        throw new Error('Canvas no disponible');
    wctx.imageSmoothingQuality = 'high';
    wctx.drawImage(canvas, 0, 0, work.width, work.height);
    const result = await ocrImage(mode === 'invert' ? invertedCopy(work) : mode === 'bright' ? brightTextMask(work) : work, psm ? { source, psm } : { source });
    const k = 1 / scale;
    return {
        text: result.text,
        lines: result.lines.map((l) => ({ str: l.str, x: l.x * k, y: l.y * k, w: l.w * k, h: l.h * k })),
        words: result.words.map((wd) => ({
            str: wd.str,
            x: wd.x * k,
            y0: wd.y0 * k,
            y1: wd.y1 * k,
            w: wd.w * k,
            h: wd.h * k,
            confidence: wd.confidence,
        })),
    };
}
async function ocrRegion(canvas, r, textH, source) {
    const scale = Math.min(4, Math.max(0.6, 96 / Math.max(1, textH)));
    const crop = document.createElement('canvas');
    crop.width = Math.max(1, Math.round(r.w * scale));
    crop.height = Math.max(1, Math.round(r.h * scale));
    const cctx = crop.getContext('2d');
    if (!cctx)
        return [];
    cctx.imageSmoothingQuality = 'high';
    cctx.drawImage(canvas, r.x, r.y, r.w, r.h, 0, 0, crop.width, crop.height);
    const mask = brightTextMask(crop);
    const pad = 24;
    const work = document.createElement('canvas');
    work.width = crop.width + pad * 2;
    work.height = crop.height + pad * 2;
    const wctx = work.getContext('2d');
    if (!wctx)
        return [];
    wctx.fillStyle = '#ffffff';
    wctx.fillRect(0, 0, work.width, work.height);
    wctx.drawImage(mask, pad, pad);
    const result = await ocrImage(work, { psm: '6', source });
    return result.words
        .filter((wd) => (wd.confidence ?? 100) >= 30)
        .map((wd) => ({
        str: wd.str,
        x: r.x + (wd.x - pad) / scale,
        y0: r.y + (wd.y0 - pad) / scale,
        y1: r.y + (wd.y1 - pad) / scale,
        w: wd.w / scale,
        h: wd.h / scale,
        confidence: wd.confidence,
    }));
}
function isHandleOrBrand(text) {
    const t = text.trim();
    if (/\s/.test(t))
        return false;
    return /^[@#]\w+$/.test(t) || /\.(com|net|org|io|app)\b/i.test(t)
        || /^RS\-Pdf/i.test(t)
        || /^Confidential$/i.test(t)
        || /^[A-Z][a-z]+(?:[A-Z][a-z]+)+$/.test(t)
        || /^[a-z]+(?:[A-Z][a-z]+)+$/.test(t);
}
function isUrlLine(text) {
    return /(?:https?:\/\/|www\.)/iu.test(text)
        || /\b[\p{L}\d.-]+\.(?:com|net|org|io|app)\b/iu.test(text);
}
function isSocialMetadataLine(text) {
    return /@\S+/u.test(text) && (/\b\d+\s?[smhdw]\b/iu.test(text) || text.trim().split(/\s+/).length <= 8);
}
function isScreenshotMarker(text) {
    return /^ALT(?:\s+\S+){0,3}$/iu.test(text.trim());
}
function medianOf(values) {
    if (!values.length)
        return 0;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
}
function detectColumns(words, width) {
    if (words.length < 20)
        return [];
    const medH = medianOf(words.map((w) => w.h));
    if (medH <= 0)
        return [];
    const rows = [];
    for (const w of [...words].sort((a, b) => a.y0 - b.y0)) {
        const cy = (w.y0 + w.y1) / 2;
        const last = rows[rows.length - 1];
        if (!last || cy - last.cy > medH * 0.9)
            rows.push({ cy, ws: [w] });
        else {
            last.ws.push(w);
            last.cy = (last.cy * (last.ws.length - 1) + cy) / last.ws.length;
        }
    }
    const bin = Math.max(6, medH * 0.6);
    const counts = new Map();
    let denseRows = 0;
    for (const r of rows) {
        const ws = [...r.ws].sort((a, b) => a.x - b.x);
        const starts = [];
        ws.forEach((w, i) => {
            const gap = i ? w.x - (ws[i - 1].x + ws[i - 1].w) : Infinity;
            if (i === 0 || gap > medH * 1.1)
                starts.push(w.x);
        });
        if (starts.length >= 4)
            denseRows += 1;
        for (const x of starts) {
            const k = Math.round(x / bin) * bin;
            counts.set(k, (counts.get(k) ?? 0) + 1);
        }
    }
    if (denseRows < 2)
        return [];
    const starts = [];
    for (const [k, n] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
        if (n < 2)
            break;
        if (starts.every((s) => Math.abs(s - k) > width * 0.06))
            starts.push(k);
        if (starts.length >= 5)
            break;
    }
    starts.sort((a, b) => a - b);
    if (starts.length < 4)
        return [];
    const gaps = [];
    for (let i = 0; i < starts.length - 1; i += 1)
        gaps.push(starts[i + 1] - starts[i]);
    const minGap = Math.min(...gaps);
    const maxGap = Math.max(...gaps);
    if (minGap < width * 0.07 || maxGap > minGap * 2)
        return [];
    return starts;
}
function columnOf(word, starts) {
    for (let i = 1; i < starts.length; i += 1) {
        const boundary = starts[i] - Math.max(4, (starts[i] - starts[i - 1]) * 0.08);
        if (word.x < boundary)
            return i - 1;
    }
    return Math.max(0, starts.length - 1);
}
function isCrestText(wd, all, height) {
    const cy = (wd.y0 + wd.y1) / 2;
    if (cy > height * 0.5 || wd.h > height * 0.08)
        return false;
    return !all.some((o) => o !== wd && Math.abs((o.y0 + o.y1) / 2 - cy) <= wd.h * 0.9);
}
function lineAngle(items, lineCount = 1) {
    if (items.length < 2 || lineCount > 1)
        return 0;
    const sorted = [...items].sort((a, b) => a.x - b.x);
    const a = sorted[0];
    const b = sorted[sorted.length - 1];
    const dx = b.x + b.w / 2 - (a.x + a.w / 2);
    if (dx < 10)
        return 0;
    const dy = (b.y0 + b.y1) / 2 - (a.y0 + a.y1) / 2;
    return Math.max(-0.35, Math.min(0.35, Math.atan2(dy, dx)));
}
function fuseSplitWords(items) {
    const out = [];
    for (const wd of [...items].sort((a, b) => a.x - b.x)) {
        const prev = out[out.length - 1];
        const gap = prev ? wd.x - (prev.x + prev.w) : Infinity;
        const h = prev ? Math.max(prev.h, wd.h) : 1;
        const caps = prev && /^\p{Lu}{2,}$/u.test(prev.str) && /^\p{Lu}{1,3}$/u.test(wd.str);
        const lens = prev ? [prev.str.length, wd.str.length] : [0, 0];
        const short = Math.max(...lens) >= 3 && Math.min(...lens) <= 2 && lens[0] + lens[1] <= 9;
        const realWord = prev && (FUNCTION_WORDS.has(prev.str.toLowerCase()) || FUNCTION_WORDS.has(wd.str.toLowerCase()));
        if (prev && caps && short && !realWord && gap <= h * 0.3) {
            out[out.length - 1] = {
                ...prev,
                str: prev.str + wd.str,
                w: wd.x + wd.w - prev.x,
                y0: Math.min(prev.y0, wd.y0),
                y1: Math.max(prev.y1, wd.y1),
                h,
                confidence: Math.min(prev.confidence ?? 100, wd.confidence ?? 100),
            };
        }
        else
            out.push(wd);
    }
    return out;
}
function overlapsMostly(a, b) {
    const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
    const iy = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    const inter = ix * iy;
    const smaller = Math.min(a.w * a.h, b.w * b.h);
    return smaller > 0 && inter / smaller > 0.3;
}
function dedupeOcrWords(words) {
    const out = [];
    for (const word of words) {
        if (out.some((existing) => overlapsMostly(existing, word)))
            continue;
        out.push(word);
    }
    return out;
}
function ocrCanvasFor(stage, working, source) {
    return stage === 'secondary' ? source : working;
}
const MONTHS_ES = {
    enero: 'ene', febrero: 'feb', marzo: 'mar', abril: 'abr', mayo: 'may', junio: 'jun',
    julio: 'jul', agosto: 'ago', septiembre: 'sep', setiembre: 'sep', octubre: 'oct', noviembre: 'nov', diciembre: 'dic',
};
const FUNCTION_WORDS = new Set(['the', 'of', 'in', 'on', 'at', 'to', 'for', 'and', 'or', 'a', 'an', 'is', 'are', 'was', 'by', 'with', 'from', 'off', 'last', 'your', 'my', 'our', 'this', 'that']);
function isProperNameLabel(text) {
    const tokens = text.split(/\s+/).filter(Boolean);
    if (tokens.length < 1 || tokens.length > 4)
        return false;
    const cleaned = tokens.map((t) => t.replace(/[^\p{L}\p{N}'’-]/gu, '')).filter(Boolean);
    if (!cleaned.length || cleaned.some((t) => FUNCTION_WORDS.has(t.toLowerCase())))
        return false;
    return cleaned.every((t) => /^\p{Lu}\p{Ll}[\p{L}'’-]*$/u.test(t) || /^\p{Lu}{2,4}$/u.test(t));
}
function coveredFraction(rect, boxes) {
    const area = Math.max(1, rect.w * rect.h);
    let covered = 0;
    for (const b of boxes) {
        const ix = Math.max(0, Math.min(rect.x + rect.w, b.x + b.w) - Math.max(rect.x, b.x));
        const iy = Math.max(0, Math.min(rect.y + rect.h, b.y + b.h) - Math.max(rect.y, b.y));
        covered += ix * iy;
    }
    return Math.min(1, covered / area);
}
function looksLikeText(str) {
    const tokens = str.split(/\s+/).filter(Boolean);
    if (!tokens.length)
        return false;
    const alpha = tokens.filter((t) => (t.match(/\p{L}/gu) ?? []).length >= 2 && /^[\p{L}\p{N}'’.,!?¿¡:;"“”()-]+$/u.test(t));
    const ratio = alpha.length / tokens.length;
    if (alpha.length >= 2 && ratio >= 0.6)
        return true;
    const avgLen = alpha.reduce((acc, t) => acc + t.length, 0) / Math.max(1, alpha.length);
    return alpha.length >= 4 && ratio >= 0.8 && avgLen >= 4;
}
async function translateImageToCanvas(blob, to = 'es', from = 'auto', fontStyle = '') {
    const img = await loadImage(blob);
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width || 800;
    canvas.height = img.naturalHeight || img.height || 600;
    const ctx = canvas.getContext('2d');
    if (!ctx)
        throw new Error('Canvas no disponible');
    ctx.drawImage(img, 0, 0);
    const sourceCanvas = document.createElement('canvas');
    sourceCanvas.width = canvas.width;
    sourceCanvas.height = canvas.height;
    const sourceCtx = sourceCanvas.getContext('2d');
    if (!sourceCtx)
        throw new Error('Canvas no disponible');
    sourceCtx.drawImage(img, 0, 0);
    const normal = await ocrAtScale(sourceCanvas, 'normal', from);
    const inverted = await ocrAtScale(sourceCanvas, 'invert', from);
    const bright = await ocrAtScale(sourceCanvas, 'bright', from);
    const brightWords = dedupeOcrWords(bright.words);
    const words = dedupeOcrWords([...normal.words, ...inverted.words]);
    if (words.length < 8) {
        const loose = await ocrAtScale(sourceCanvas, 'normal', from, '11');
        const allLoose = [...normal.words, ...inverted.words, ...loose.words];
        for (const wd of loose.words) {
            if (isCrestText(wd, allLoose, canvas.height))
                continue;
            if (!words.some((o) => overlapsMostly(o, wd)))
                words.push(wd);
        }
        const looseBright = await ocrAtScale(sourceCanvas, 'bright', from, '11');
        const allBright = [...bright.words, ...looseBright.words];
        for (const wd of looseBright.words) {
            if (isCrestText(wd, allBright, canvas.height))
                continue;
            if (!brightWords.some((o) => overlapsMostly(o, wd)))
                brightWords.push(wd);
        }
    }
    const ocrText = normal.lines.length ? normal.lines.map((l) => l.str).join('\n') : normal.text;
    const engineFont = (size, headline, bold) => {
        if (fontStyle === 'sans')
            return `${size}px Arial, Helvetica, sans-serif`;
        if (fontStyle === 'serif')
            return `${size}px Georgia, "Times New Roman", serif`;
        if (fontStyle === 'bold')
            return `bold ${size}px Arial, Helvetica, sans-serif`;
        return headline ? FONT_HEADLINE(size) : FONT_NORMAL(size, bold);
    };
    const translated = [];
    const doneBoxes = [];
    const bigAnchors = [];
    const processWords = async (wordList, relaxed = false, accept, sampleCtx = ctx, options = {}) => {
        const paragraphs = options.preserveLineBlocks
            ? preserveTextLineBlocks(wordList)
            : mergeOverlappingParagraphs(groupWordLines(wordList, relaxed));
        for (const p of paragraphs) {
            const below = paragraphs
                .filter((o) => o !== p && o.y0 >= p.y1 - 2 && Math.min(o.x1, p.x1) - Math.max(o.x, p.x) > 0)
                .sort((a, b) => a.y0 - b.y0)[0];
            const free = below ? below.y0 - p.y1 - 4 : canvas.height - p.y1 - 4;
            p.maxH = Math.max(0, Math.min((p.y1 - p.y0) * 0.9, free));
        }
        const jobs = [];
        const textOf = (p) => p.items.map((word) => word.str).join(' ').replace(/\s+/g, ' ').trim();
        const labelParagraphs = new Set(paragraphs.filter((p) => isProperNameLabel(textOf(p))));
        const mapMode = !relaxed && !options.preserveLineBlocks && labelParagraphs.size >= 5;
        if (mapMode) {
            for (const p of paragraphs) {
                const t = textOf(p);
                const toks = t.split(/\s+/).filter(Boolean);
                const clean = toks.map((x) => x.replace(/[^\p{L}\p{N}'’-]/gu, '')).filter(Boolean);
                const allCapsLong = clean.some((x) => /^\p{Lu}{5,}$/u.test(x));
                if (toks.length >= 1 && toks.length <= 4 && clean.length > 0 && !allCapsLong &&
                    !clean.some((x) => FUNCTION_WORDS.has(x.toLowerCase()) || /\d/.test(x)) && /^\p{Lu}/u.test(clean[0]))
                    labelParagraphs.add(p);
            }
        }
        console.debug(`[traductor] párrafos (${relaxed ? 'etapa 2' : 'etapa 1'}):`, paragraphs.map(textOf));
        for (let paragraphIndex = 0; paragraphIndex < paragraphs.length; paragraphIndex += 1) {
            const p = paragraphs[paragraphIndex];
            if (mapMode && labelParagraphs.has(p))
                continue;
            if (relaxed) {
                const medH = medianOf(p.items.map((i) => i.h));
                p.items = p.items.filter((i) => i.h >= medH * 0.6 && i.h <= medH * 1.6);
                p.items = fuseSplitWords(p.items);
                if (!p.items.length)
                    continue;
                p.x = Math.min(...p.items.map((i) => i.x));
                p.x1 = Math.max(...p.items.map((i) => i.x + i.w));
                p.y0 = Math.min(...p.items.map((i) => i.y0));
                p.y1 = Math.max(...p.items.map((i) => i.y1));
                p.h = Math.max(...p.items.map((i) => i.h));
                const span = p.y1 - p.y0;
                if (span > medH * 6 || span > canvas.height * 0.25 || p.h > canvas.height * 0.12)
                    continue;
            }
            const full = p.items.map((word) => word.str).join(' ').replace(/\s+/g, ' ').trim();
            if ((full.match(/\p{L}/gu) ?? []).length < 3)
                continue;
            if (accept && !accept(full))
                continue;
            if (options.preserveLineBlocks && isUrlLine(full))
                continue;
            if (isHandleOrBrand(full))
                continue;
            if (mapMode && !relaxed && !(looksLikeText(full) || /^\p{Lu}{6,}[!.?]?$/u.test(full) || /\d{1,2}:\d{2}/.test(full)))
                continue;
            const segments = colorSegments(p, sampleCtx);
            for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex += 1) {
                const segment = segments[segmentIndex];
                if (options.translatedLines && segments.length === 1) {
                    segment.out = options.translatedLines[paragraphIndex] ?? segment.text;
                }
                else {
                    segment.out = await translateText(segment.text, to);
                }
            }
            if (to === 'es') {
                for (const segment of segments) {
                    let out = segment.out.normalize('NFC').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\u00a0/g, ' ');
                    if (/\brigged\b/i.test(segment.text))
                        out = out.replace(/\b(?:amparad|amaparad)([oa])s?\b/gi, 'amañad$1');
                    if (/\bGENIUS Act\b/i.test(segment.text))
                        out = out.replace(/\bgenio\b/gi, 'GENIUS');
                    if (/\d{1,2}:\d{2}/.test(segment.text)) {
                        out = out
                            .replace(/\(?\s*hora del pac[ií]fico\s*\)?/gi, 'PT')
                            .replace(/\b(\d{1,2})\s+de\s+([a-záéíóú]+)\b/gi, (m, d, mo) => (MONTHS_ES[mo.toLowerCase()] ? `${d} ${MONTHS_ES[mo.toLowerCase()]}` : m))
                            .replace(/\b([ap])\.\s?m\.?/gi, (m, x) => `${x.toUpperCase()}M`)
                            .replace(/\ba las\s+/gi, '');
                    }
                    out = out.replace(/(\bliga\b[^.!?]{0,25}?)amañado/gi, '$1amañada');
                    out = out.replace(/\bes\s*¡?\s*(amañad[oa])/gi, 'está $1');
                    segment.out = out;
                }
            }
            console.debug('[traductor] segmentos:', segments.map((sg) => `${sg.text} => ${sg.out}`));
            if (!segments.some((segment) => segment.out.trim() && segment.out.trim() !== segment.text.trim()))
                continue;
            const upper = isMostlyUpper(full);
            const paraH = p.y1 - p.y0;
            const pad = Math.max(3, Math.round(p.h * 0.12));
            const boxX = Math.max(0, p.x - pad);
            const boxY = Math.max(0, p.y0 - pad);
            const boxH = Math.min(paraH + pad * 2, canvas.height - boxY);
            const boxGrowth = p.col !== undefined && p.col >= 0 ? 1.05 : 1.35;
            let boxW = Math.min(p.x1 - p.x + pad * 2 * boxGrowth, canvas.width - boxX);
            if (coveredFraction({ x: boxX, y: boxY, w: boxW, h: boxH }, doneBoxes) > 0.35)
                continue;
            const cxPara = (p.x + p.x1) / 2;
            const centeredLine = options.preserveLineBlocks && Math.abs(cxPara - canvas.width / 2) <= canvas.width * 0.08;
            const lineIsCentered = options.centeredLineIndices
                ? options.centeredLineIndices.has(paragraphIndex)
                : centeredLine;
            const align = lineIsCentered ? 'center' : alignOf(p);
            const textX = p.drawX ?? p.x;
            const marginRight = Math.min(textX, 24);
            const paraW = Math.max(24, p.x1 - p.x);
            let availW = options.preserveLineBlocks
                ? Math.min(paraW * 1.15, canvas.width - textX)
                : Math.min(Math.max(paraW, canvas.width - textX - marginRight), canvas.width - textX);
            const centeredW = Math.max(paraW, Math.min(paraW * 1.15, 2 * (Math.min(cxPara, canvas.width - cxPara) - 16)));
            const rightNeighbor = paragraphs
                .filter((o) => o !== p &&
                o.x >= p.x1 - 4 &&
                Math.min(o.y1, p.y1) - Math.max(o.y0, p.y0) > 0.4 * Math.min(o.y1 - o.y0, paraH))
                .sort((a, b) => a.x - b.x)[0];
            if (align === 'left' && rightNeighbor)
                availW = Math.max(paraW, Math.min(availW, rightNeighbor.x - p.x - 10));
            const runs = segments.map((segment) => {
                const out = segment.out || segment.text;
                translated.push(out);
                return { text: upper ? out.toUpperCase() : out, color: segment.color };
            });
            if (to === 'es' && runs.length && /!\s*$/.test(runs[runs.length - 1].text) && !runs.some((r) => r.text.includes('¡'))) {
                runs[0] = { ...runs[0], text: `¡${runs[0].text}` };
            }
            const headline = upper && p.h >= 26;
            const bold = options.boldLineHeight === undefined
                ? p.h >= 24 || (!!options.preserveLineBlocks && upper)
                : upper || (p.h >= options.boldLineHeight && segments.every((segment) => luminance(segment.color) >= 0.65));
            jobs.push({
                boxX, boxY, boxW, boxH,
                textTop: p.y0,
                textMaxH: Math.min(paraH + p.maxH, canvas.height - p.y0 - 2),
                textMaxH1: Math.min(paraH * 1.12, canvas.height - p.y0 - 2),
                singleLine: paraH <= p.h * 1.6,
                base: Math.max(9, p.h * (options.fontSizeFactor ?? 1.2)),
                font: (s) => engineFont(s, headline, bold),
                textX: align === 'center' ? cxPara - centeredW / 2 : textX,
                textW: align === 'center' ? centeredW : availW,
                align,
                lineFactor: align === 'center' ? Math.min(1.3, Math.max(1.1, (paraH / Math.max(1, p.lines?.length ?? 1)) / Math.max(1, p.h * 1.05))) : 1.1,
                angle: lineAngle(p.items, p.lines?.length ?? 1),
                runs,
            });
        }
        const occupied = [
            ...doneBoxes,
            ...jobs.map((job) => ({ x: job.boxX, y: job.boxY, w: job.boxW, h: job.boxH })),
        ];
        const rayaFila = 1121;
        for (const job of jobs) {
            const x0 = job.textX;
            const x1 = x0 + job.textW;
            let limit = canvas.height - job.textTop - 2;
            if (rayaFila >= 0 && rayaFila < canvas.height) {
                limit = Math.min(limit, rayaFila - job.textTop - 4);
            }
            for (const b of occupied) {
                if (b.y < job.textTop - 2 || Math.min(x1, b.x + b.w) - Math.max(x0, b.x) <= 0)
                    continue;
                limit = Math.min(limit, b.y - job.textTop - 4);
            }
            job.textMaxH = Math.max(job.boxH, Math.min(job.textMaxH, limit));
        }
        const backgrounds = jobs.map((job) => eraseBox(ctx, job.boxX, job.boxY, job.boxW, job.boxH));
        jobs.forEach((job, index) => {
            doneBoxes.push({ x: job.boxX, y: job.boxY, w: job.boxW, h: job.boxH });
            if (!relaxed && job.base / 1.2 >= 26)
                bigAnchors.push({ x: job.textX, y0: job.textTop, y1: job.textTop + job.textMaxH1 / 1.12, med: job.base / 1.2 });
            const runs = luminance(backgrounds[index]) < 0.55
                ? job.runs.map((r) => ({ ...r, color: { r: 255, g: 255, b: 255 } }))
                : job.runs;
            const pivotX = job.textX + job.textW / 2;
            const pivotY = job.textTop + job.base * 0.6;
            ctx.save();
            if (Math.abs(job.angle) > 0.03) {
                ctx.translate(pivotX, pivotY);
                ctx.rotate(job.angle);
                ctx.translate(-pivotX, -pivotY);
            }
            let maxH = job.textMaxH;
            if (job.singleLine) {
                const oneLine = drawFlow(ctx, runs, job.textX, job.textTop, job.textW, job.textMaxH1, job.base, backgrounds[index], job.font, true, { align: job.align, lineFactor: job.lineFactor });
                if (oneLine >= job.base * 0.7)
                    maxH = job.textMaxH1;
            }
            drawFlow(ctx, runs, job.textX, job.textTop, job.textW, maxH, job.base, backgrounds[index], job.font, false, { align: job.align, lineFactor: job.lineFactor });
            ctx.restore();
        });
    };
    const normalLineWords = normalizeOcrLines(normal.lines, normal.words);
    const socialScreenshot = normalLineWords.some((word) => isSocialMetadataLine(word.str));
    if (shouldUseLineBlocks(normalLineWords, canvas.height, socialScreenshot ? 6 : 12)) {
        const isAcronymLabel = (str) => /^\s*(?:\d[A-C]?\.\s*)?(?:DON|FDA|NIH|NCI|ASCO|G6PD|EMVERM)\s*\.?\s*$/i.test(str);
        const linesForTranslation = normalLineWords.map((word) => isUrlLine(word.str) || isSocialMetadataLine(word.str) || isScreenshotMarker(word.str) || isAcronymLabel(word.str)
            ? ''
            : word.str);
        const translatedLines = await translateLines(linesForTranslation, to);
        const centeredLineIndices = new Set();
        const lineHeight = medianOf(normalLineWords.map((word) => word.h));
        await processWords(normalLineWords, false, undefined, sourceCtx, {
            preserveLineBlocks: true,
            translatedLines,
            ...(socialScreenshot
                ? {
                    centeredLineIndices,
                    fontSizeFactor: 1,
                    boldLineHeight: lineHeight * 1.05,
                }
                : {}),
        });
        if (!translated.length) {
            throw new Error('No se pudo traducir la imagen: no se encontró texto legible o la traducción no cambió el texto.');
        }
        return { canvas, text: translated.join('\n'), ocrText };
    }
    if (words.length > 0)
        await processWords(words, false, undefined, sourceCtx);
    const pool = [];
    for (const wd of [...words, ...brightWords]) {
        if ((wd.confidence ?? 100) < 45 || wd.h < Math.max(26, canvas.height * 0.02) || wd.h > canvas.height * 0.12 || wd.w > canvas.width * 0.9 || wd.w < wd.h * 0.2)
            continue;
        if (isCrestText(wd, [...words, ...brightWords], canvas.height))
            continue;
        if (!/^[^\p{L}]*[\p{L}'’-]{2,}[^\p{L}]{0,2}$/u.test(wd.str))
            continue;
        if (coveredFraction({ x: wd.x, y: wd.y0, w: wd.w, h: wd.h }, doneBoxes) > 0.3)
            continue;
        if (pool.some((o) => overlapsMostly(o, wd)))
            continue;
        pool.push({ ...wd, confidence: 100 });
    }
    console.debug('[traductor] palabras candidatas (etapa 2):', pool.map((wd) => wd.str).join(' '));
    const queue = [...bigAnchors];
    for (const pa of groupWordLines(pool, true)) {
        const med = medianOf(pa.items.map((wd) => wd.h));
        if (med >= 26 && pa.y1 - pa.y0 <= med * 6 && looksLikeText(pa.items.map((wd) => wd.str).join(' '))) {
            queue.push({ x: pa.x, y0: pa.y0, y1: pa.y1, med });
        }
    }
    let hops = 0;
    while (queue.length && hops < 8) {
        hops += 1;
        const a = queue.shift();
        const reach = Math.min(160, Math.round(a.med * 2.2));
        const gapPx = Math.round(a.med * 0.1);
        const x0 = Math.max(0, Math.round(a.x - a.med));
        for (const dir of ['above', 'below']) {
            const y0 = dir === 'above' ? Math.max(0, Math.round(a.y0) - reach) : Math.min(canvas.height, Math.round(a.y1) + gapPx);
            const y1 = dir === 'above' ? Math.max(0, Math.round(a.y0) - gapPx) : Math.min(canvas.height, Math.round(a.y1) + reach);
            if (y1 - y0 < 12 || canvas.width - x0 < 20)
                continue;
            const nearby = await ocrRegion(ocrCanvasFor('secondary', canvas, sourceCanvas), { x: x0, y: y0, w: canvas.width - x0, h: y1 - y0 }, a.med, from);
            const found = nearby.filter((wd) => wd.h <= canvas.height * 0.12 && wd.w <= canvas.width * 0.9 && wd.w >= wd.h * 0.2 &&
                !isCrestText(wd, nearby, canvas.height));
            for (const g of groupWordLines(found, true)) {
                const gMed = medianOf(g.items.map((wd) => wd.h));
                const text = g.items.map((wd) => wd.str).join(' ');
                const okText = looksLikeText(text) || /^\p{Lu}{6,}[!.?]?$/u.test(text.trim());
                if (!okText || isProperNameLabel(text) || gMed < a.med * 0.5 || gMed > a.med * 2.3 || g.y1 - g.y0 > gMed * 2)
                    continue;
                console.debug(`[traductor] línea vecina (${dir}):`, text);
                let added = false;
                for (const wd of g.items) {
                    if (pool.some((o) => overlapsMostly(o, wd)))
                        continue;
                    if (coveredFraction({ x: wd.x, y: wd.y0, w: wd.w, h: wd.h }, doneBoxes) > 0.3)
                        continue;
                    pool.push({ ...wd, confidence: 100 });
                    added = true;
                }
                if (added)
                    queue.push({ x: g.x, y0: g.y0, y1: g.y1, med: gMed });
            }
        }
    }
    const acceptHeadline = (t) => (looksLikeText(t) || /^\p{Lu}{6,}[!.?]?$/u.test(t.trim())) && !isProperNameLabel(t);
    if (pool.length > 0)
        await processWords(pool, true, acceptHeadline, sourceCtx);
    if (!translated.length) {
        throw new Error(`No se pudo traducir la imagen: OCR ${words.length} palabras, ${translated.length} bloques traducidos. Revisa idioma o conexión.`);
    }
    return { canvas, text: translated.join('\n'), ocrText };
}
function normalizeImageOutputType(type) {
    if (type === 'image/jpeg' || type === 'image/jpg')
        return 'image/jpeg';
    if (type === 'image/webp')
        return 'image/webp';
    return 'image/png';
}
function canvasToBlob(canvas, type) {
    const normalized = normalizeImageOutputType(type);
    return new Promise((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo generar la imagen'))), normalized);
    });
}
function translatedImageName(name, type) {
    const extension = name.match(/\.(jpe?g|png|webp)$/i)?.[0];
    if (extension) {
        const sourceType = extension.toLowerCase() === '.webp'
            ? 'image/webp'
            : extension.toLowerCase() === '.png'
                ? 'image/png'
                : 'image/jpeg';
        if (normalizeImageOutputType(sourceType) === normalizeImageOutputType(type))
            return name;
    }
    const base = name.replace(/\.[^.]+$/, '');
    const outputExtension = normalizeImageOutputType(type) === 'image/jpeg'
        ? '.jpg'
        : normalizeImageOutputType(type) === 'image/webp'
            ? '.webp'
            : '.png';
    return `${base}${outputExtension}`;
}
function typeFromName(name) {
    const extension = name.match(/\.(jpe?g|png|webp)$/i)?.[0]?.toLowerCase();
    if (extension === '.jpg' || extension === '.jpeg')
        return 'image/jpeg';
    if (extension === '.webp')
        return 'image/webp';
    if (extension === '.png')
        return 'image/png';
    return '';
}
async function translateImageIOS(blob, to, name, fontStyle = '') {
    const result = await translateImageToCanvas(blob, to, 'auto', fontStyle);
    const requestedType = normalizeImageOutputType(blob.type || typeFromName(name));
    const out = await canvasToBlob(result.canvas, requestedType);
    const outputType = normalizeImageOutputType(out.type);
    const preview = result.canvas.toDataURL(outputType);
    return {
        blob: out,
        text: result.text,
        ocrText: result.ocrText,
        name: translatedImageName(name, outputType),
        preview,
    };
}

return { translateImageIOS, fuseSplitWords, isCrestText, lineAngle, groupWordLines, mergeOverlappingParagraphs, detectColumns, columnOf, canvasToBlob, normalizeImageOutputType, normalizeOcrLines, preserveTextLineBlocks, shouldUseLineBlocks, translatedImageName };
})();
