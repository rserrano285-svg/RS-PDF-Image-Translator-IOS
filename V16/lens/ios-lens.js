/**
 * Motor OCR sin API key para la PWA iOS (V16/lens/ios-lens.js).
 * Tesseract.js v7 (WASM, 100+ idiomas) + traducción ya existente en index.html.
 * No habla con lensfrontend-pa.googleapis.com: elimina la API key expuesta.
 */

const TESSERACT_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js';

const TESS_LANG = {
  es: 'spa', en: 'eng', fr: 'fra', de: 'deu', it: 'ita', pt: 'por',
  nl: 'nld', pl: 'pol', ru: 'rus', zh: 'chi_sim', ja: 'jpn', ko: 'kor',
  ar: 'ara', tr: 'tur', hi: 'hin', sv: 'swe',
};

let workerPromise = null;
let currentLangs = '';

const OCR_BAR_CSS = `
#ocr-status{position:fixed;left:50%;bottom:calc(18px + env(safe-area-inset-bottom));transform:translateX(-50%);
width:min(340px,calc(100% - 32px));z-index:9999;background:rgba(15,23,42,.95);color:#e8eef7;
border:1px solid rgba(96,165,250,.35);border-radius:14px;padding:12px 14px;box-shadow:0 12px 32px rgba(0,0,0,.35);
font:600 13px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;backdrop-filter:blur(12px)}
#ocr-status .ocr-row{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}
#ocr-status .ocr-bar{height:6px;border-radius:99px;background:rgba(255,255,255,.12);overflow:hidden}
#ocr-status .ocr-bar i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#3b82f6,#8b5cf6);
animation:ocr-slide 1.1s linear infinite}
@keyframes ocr-slide{0%{transform:translateX(-100%)}100%{transform:translateX(320%)}}`;

function ensureStatusUi() {
  if (document.getElementById('ocr-status')) return;
  const st = document.createElement('style');
  st.textContent = OCR_BAR_CSS;
  document.head.appendChild(st);
  const box = document.createElement('div');
  box.id = 'ocr-status';
  box.style.display = 'none';
  box.innerHTML = '<div class="ocr-row"><span id="ocr-label">OCR 0%</span><span id="ocr-pct">0%</span></div><div class="ocr-bar"><i></i></div>';
  (document.body || document.documentElement).appendChild(box);
}

function showOcrStatus(label, pct) {
  ensureStatusUi();
  const box = document.getElementById('ocr-status');
  box.style.display = 'block';
  document.getElementById('ocr-label').textContent = label;
  document.getElementById('ocr-pct').textContent = pct == null ? '' : Math.round(pct) + '%';
}

function hideOcrStatus() {
  const box = document.getElementById('ocr-status');
  if (box) box.style.display = 'none';
}

const OCR_STAGES = [
  ['loading tesseract core', 0, 15],
  ['initializing tesseract', 0, 15],
  ['loading language traineddata', 15, 55],
  ['initializing api', 55, 65],
  ['recognizing text', 65, 100],
];

function setProgress(text, m) {
  const el = document.getElementById('progress-text');
  const box = document.getElementById('progress');
  if (el && box) { box.classList.add('on'); el.textContent = text; }
  if (m) {
    const stage = OCR_STAGES.find(([s]) => m.status?.includes(s));
    if (stage) {
      const pct = stage[1] + (m.progress || 0) * (stage[2] - stage[1]);
      showOcrStatus('OCR ' + Math.round(pct) + '%', pct);
      return;
    }
  }
  showOcrStatus(text, null);
}

function loadScript(src) {
  if (window.Tesseract?.createWorker) return Promise.resolve(window.Tesseract);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => window.Tesseract?.createWorker
      ? resolve(window.Tesseract)
      : reject(new Error('Tesseract.js no se cargó correctamente'));
    s.onerror = () => reject(new Error('No se pudo descargar Tesseract.js (requiere internet)'));
    document.head.appendChild(s);
  });
}

export async function lensInit() {
  document.title = 'RS PDF Image Translator · OCR v16f';
  if (!workerPromise) {
    workerPromise = loadScript(TESSERACT_CDN)
      .then((T) => T.createWorker('eng', 1, {
        logger: (m) => {
          if (m.status === 'loading language traineddata' || m.status === 'recognizing text') {
            setProgress(`OCR (${m.status.replace('loading ', 'cargando ')}): ${Math.round((m.progress || 0) * 100)}%`);
          }
        },
      }))
      .catch((e) => { workerPromise = null; throw e; });
  }
  return workerPromise;
}

async function ensureLang(code) {
  const lang = TESS_LANG[code] || 'eng';
  if (lang === currentLangs) return;
  await lensInit();
  if (!currentLangs) currentLangs = 'eng';
  if (lang !== currentLangs) {
    await worker.reinitialize(lang);
    currentLangs = lang;
  }
}

// Reagrupa las palabras por altura: en infografías Tesseract suele partir o juntar renglones mal.
function flattenBlocks(blocks, width, height) {
  const all = [];
  const walk = (node) => {
    if (!node) return;
    for (const line of node.lines || []) {
      for (const w of line.words || []) {
        const str = (w.text || '').replace(/\s+/g, ' ').trim();
        const b = w.bbox || {};
        if (!str || b.x1 <= b.x0 || b.y1 <= b.y0) continue;
        all.push({
          str, x: b.x0, y0: b.y0, y1: b.y1,
          w: b.x1 - b.x0, h: b.y1 - b.y0,
          confidence: w.confidence ?? 100,
        });
      }
    }
    for (const child of node.paragraphs || node.blocks || []) walk(child);
  };
  for (const b of blocks || []) walk(b);
  all.sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2 || a.x - b.x);

  const rows = [];
  for (const w of all) {
    const cy = (w.y0 + w.y1) / 2;
    let row = null;
    for (const r of rows) {
      if (Math.abs(r.cy - cy) <= Math.max(6, Math.min(r.medH, w.h) * 0.55)) { row = r; break; }
    }
    if (row) {
      row.items.push(w);
      row.x = Math.min(row.x, w.x);
      row.x1 = Math.max(row.x1, w.x + w.w);
      row.y0 = Math.min(row.y0, w.y0);
      row.y1 = Math.max(row.y1, w.y1);
      row.cy = (row.y0 + row.y1) / 2;
      row.medH = median(row.items.map((i) => i.h));
    } else {
      rows.push({ items: [w], x: w.x, x1: w.x + w.w, y0: w.y0, y1: w.y1, cy, medH: w.h });
    }
  }
  // Un mismo renglón visual puede tener dos columnas separadas por un espacio grande
  const lines = [];
  for (const r of rows) {
    const items = [...r.items].sort((a, b) => a.x - b.x);
    let group = [];
    const flush = () => {
      if (!group.length) return;
      lines.push({
        str: group.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim(),
        x: Math.min(...group.map((i) => i.x)),
        y0: Math.min(...group.map((i) => i.y0)),
        y1: Math.max(...group.map((i) => i.y1)),
        w: Math.max(...group.map((i) => i.x + i.w)) - Math.min(...group.map((i) => i.x)),
        h: Math.max(...group.map((i) => i.h)),
        conf: median(group.map((i) => i.confidence)),
        words: group.length,
      });
      group = [];
    };
    for (const it of items) {
      const last = group[group.length - 1];
      if (last && it.x - (last.x + last.w) > Math.max(24, r.medH * 1.4)) flush();
      group.push(it);
    }
    flush();
  }
  lines.sort((a, b) => a.y0 - b.y0 || a.x - b.x);
  return { text: lines.map((l) => l.str).join('\n'), lines, words: all };
}

function median(values) {
  const a = [...values].sort((x, y) => x - y);
  return a.length ? a[Math.floor(a.length / 2)] : 0;
}

export async function lensOcrCanvas(canvas, options = {}) {
  const from = options.source && options.source !== 'auto' ? options.source : '';
  const to = options.target || document.getElementById('lang')?.value || 'es';
  await ensureLang(from || (to === 'es' ? 'en' : 'es'));
  const worker = await lensInit();
  const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
  const ocr = flattenBlocks(data.blocks, canvas.width, canvas.height);
  ocr.text = data.text || ocr.text;
  return ocr;
}

// No traducir números, @handles, URLs ni nombres propios de una sola palabra.
function shouldTranslate(line) {
  const s = line.str.trim();
  const letters = (s.match(/\p{L}/gu) || []).length;
  if (letters < 3 || line.conf < 40) return false;
  if (/^[@#]|^https?:\/\/|^\S+\.(com|net|org|io)\b/i.test(s)) return false;
  if (/^[\d\s.,:;/°%+\-–—()·|»«]+$/.test(s)) return false;
  if (letters / Math.max(1, s.replace(/\s/g, '').length) < 0.45) return false;
  // Etiquetas de mapa / nombres propios: una sola palabra capitalizada (Ocala, Daytona, Miami…)
  if (!/\s/.test(s) && /^\p{Lu}[\p{Lu}\p{Ll}]*$/u.test(s)) return false;
  return true;
}

async function translate(text, to, from) {
  if (!text?.trim()) return '';
  if (typeof window.__iosTranslate === 'function') {
    return window.__iosTranslate(text, to, from === 'auto' ? '' : from);
  }
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${from || 'auto'}&tl=${to}&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('No se pudo traducir (HTTP ' + res.status + ')');
  const data = await res.json();
  return Array.isArray(data[0]) ? data[0].map((s) => s[0] || '').join('') : '';
}

function readRect(ctx, x, y, w, h) {
  const x0 = Math.max(0, Math.floor(x)), y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(ctx.canvas.width, Math.ceil(x + w)), y1 = Math.min(ctx.canvas.height, Math.ceil(y + h));
  if (x1 <= x0 || y1 <= y0) return null;
  try { return { data: ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data, w: x1 - x0, h: y1 - y0 }; }
  catch { return null; }
}

function colorAt(data, w, h, px, py) {
  const i = (Math.min(h - 1, Math.max(0, py)) * w + Math.min(w - 1, Math.max(0, px))) * 4;
  return { r: data[i], g: data[i + 1], b: data[i + 2] };
}

const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
const toHex = (c) => `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;
const lum = (c) => (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;

// Borra el texto original SOLO si el fondo es liso o un degradado suave.
// Si hay textura (foto, mapa, escudo, pinceladas), devuelve null y el original queda intacto.
function eraseBox(ctx, bx, by, bw, bh) {
  const pad = 3;
  const x = Math.max(0, Math.floor(bx - pad));
  const y = Math.max(0, Math.floor(by - pad));
  const w = Math.min(ctx.canvas.width - x, Math.ceil(bw + pad * 2));
  const h = Math.min(ctx.canvas.height - y, Math.ceil(bh + pad * 2));
  if (w <= 1 || h <= 1) return null;
  const area = readRect(ctx, x, y, w, h);
  if (!area) return null;
  const d = area.data;
  const L = [], R = [], T = [], B = [];
  let minL = 1, maxL = 0, rough = 0, nRough = 0;
  const sample = (c, prev) => {
    const l = lum(c);
    minL = Math.min(minL, l); maxL = Math.max(maxL, l);
    if (prev) { rough += Math.abs(l - prev); nRough++; }
    return l;
  };
  let prev = null;
  for (let py = 0; py < h; py++) {
    const l = colorAt(d, w, h, 0, py), r = colorAt(d, w, h, w - 1, py);
    L.push(l); R.push(r); prev = sample(l, prev); prev = sample(r, prev);
  }
  prev = null;
  for (let px = 0; px < w; px++) {
    const t = colorAt(d, w, h, px, 0), b = colorAt(d, w, h, px, h - 1);
    T.push(t); B.push(b); prev = sample(t, prev); prev = sample(b, prev);
  }
  const roughness = nRough ? rough / nRough : 0;
  // Fondo texturado: no se puede reconstruir sin inpainting de Lens → dejar original.
  if (roughness > 0.045 || (maxL - minL > 0.14 && roughness > 0.025)) return null;
  if (maxL - minL < 0.14) {
    const buckets = new Map();
    for (let py = 0; py < h; py += Math.max(1, Math.floor(h / 12))) {
      for (let px = 0; px < w; px += Math.max(1, Math.floor(w / 60))) {
        const c = colorAt(d, w, h, px, py);
        const k = `${c.r >> 4}-${c.g >> 4}-${c.b >> 4}`;
        const b = buckets.get(k) || { n: 0, r: 0, g: 0, b: 0 };
        b.n++; b.r += c.r; b.g += c.g; b.b += c.b; buckets.set(k, b);
      }
    }
    const best = [...buckets.values()].sort((a, b) => b.n - a.n)[0];
    const solid = best ? { r: best.r / best.n, g: best.g / best.n, b: best.b / best.n } : { r: 255, g: 255, b: 255 };
    ctx.fillStyle = toHex(solid);
    ctx.fillRect(x, y, w, h);
    return solid;
  }
  const out = ctx.createImageData(w, h);
  for (let py = 0; py < h; py++) {
    const ty = h > 1 ? py / (h - 1) : 0;
    for (let px = 0; px < w; px++) {
      const tx = w > 1 ? px / (w - 1) : 0;
      const l = L[py], r = R[py], t = T[px], b = B[px];
      const hz = { r: l.r + (r.r - l.r) * tx, g: l.g + (r.g - l.g) * tx, b: l.b + (r.b - l.b) * tx };
      const vt = { r: t.r + (b.r - t.r) * ty, g: t.g + (b.g - t.g) * ty, b: t.b + (b.b - t.b) * ty };
      const c = { r: (hz.r + vt.r) / 2, g: (hz.g + vt.g) / 2, b: (hz.b + vt.b) / 2 };
      const i = (py * w + px) * 4;
      out.data[i] = c.r; out.data[i + 1] = c.g; out.data[i + 2] = c.b; out.data[i + 3] = 255;
    }
  }
  ctx.putImageData(out, x, y);
  return { r: (L[0].r + R[0].r + T[0].r + B[0].r) / 4, g: (L[0].g + R[0].g + T[0].g + B[0].g) / 4, b: (L[0].b + R[0].b + T[0].b + B[0].b) / 4 };
}

// Color de la tinta original: el color dominante que se aleja del fondo.
function inkColor(ctx, x, y, w, h, bg) {
  const area = readRect(ctx, x, y, w, h);
  if (!area) return null;
  const buckets = new Map();
  let total = 0;
  for (let py = 0; py < area.h; py += Math.max(1, Math.floor(area.h / 20))) {
    for (let px = 0; px < area.w; px += Math.max(1, Math.floor(area.w / 80))) {
      const i = (py * area.w + px) * 4;
      if (area.data[i + 3] < 200) continue;
      const c = { r: area.data[i], g: area.data[i + 1], b: area.data[i + 2] };
      if (Math.abs(c.r - bg.r) + Math.abs(c.g - bg.g) + Math.abs(c.b - bg.b) < 75) continue;
      total++;
      const k = `${c.r >> 4}-${c.g >> 4}-${c.b >> 4}`;
      const b = buckets.get(k) || { n: 0, r: 0, g: 0, b: 0 };
      b.n++; b.r += c.r; b.g += c.g; b.b += c.b; buckets.set(k, b);
    }
  }
  const best = [...buckets.values()].sort((a, b) => b.n - a.n)[0];
  const ratio = best ? best.n / Math.max(1, total) : 0;
  return ratio >= 0.012
    ? { color: { r: best.r / best.n, g: best.g / best.n, b: best.b / best.n }, ratio }
    : { color: null, ratio };
}

function isMostlyUpper(s) {
  const letters = s.match(/\p{L}/gu) || [];
  if (letters.length < 4) return false;
  return letters.filter((c) => c === c.toUpperCase() && c !== c.toLowerCase()).length / letters.length > 0.75;
}

function drawFitted(ctx, text, x, y, w, h, base, color, bold, shadow, headline) {
  const words = text.split(/\s+/).filter(Boolean);
  const family = headline ? 'Impact, "Arial Black", "Arial Narrow", sans-serif' : 'Arial, Helvetica, sans-serif';
  const font = (size) => `${bold ? 'bold ' : ''}${size}px ${family}`;
  const layout = (size) => {
    ctx.font = font(size);
    const rows = [];
    let cur = '';
    for (const word of words) {
      const test = cur ? cur + ' ' + word : word;
      if (cur && ctx.measureText(test).width > w) { rows.push(cur); cur = word; }
      else cur = test;
    }
    if (cur) rows.push(cur);
    return rows;
  };
  let lo = 6, hi = Math.max(6, Math.min(base, 160)), size = 6, rows = [];
  for (let i = 0; i < 15; i++) {
    const mid = (lo + hi) / 2;
    const r = layout(mid);
    if (r.every((s) => ctx.measureText(s).width <= w) && r.length * mid * 1.08 <= h) {
      size = mid; rows = r; lo = mid;
    } else hi = mid;
  }
  if (!rows.length) { size = lo; rows = layout(size); }
  ctx.font = font(size);
  ctx.textBaseline = 'top';
  if (shadow) { ctx.shadowColor = 'rgba(0,0,0,0.65)'; ctx.shadowBlur = Math.max(1, size * 0.09); ctx.shadowOffsetY = Math.max(1, size * 0.05); }
  rows.slice(0, Math.max(1, Math.floor(h / (size * 1.08))))
    .forEach((row, i) => ctx.fillText(row, x, y + i * size * 1.08));
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
}

export async function lensRenderCanvas(canvas, to, from = '') {
  showOcrStatus('OCR 0%', 0);
  try {
  const ocr = await lensOcrCanvas(canvas, { source: from, target: to });
  const usable = ocr.lines.filter(shouldTranslate);
  if (!usable.length) throw new Error('No se encontró texto traducible con OCR.');

  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext('2d');
  ctx.drawImage(canvas, 0, 0);

  showOcrStatus('Traduciendo…', 100);
  const translated = new Array(usable.length);
  let idx = 0;
  await Promise.all(Array.from({ length: Math.min(4, usable.length) }, async () => {
    while (idx < usable.length) {
      const i = idx++;
      try { translated[i] = await translate(usable[i].str, to, from); }
      catch { translated[i] = usable[i].str; }
    }
  }));

  let painted = 0;
  const doneBoxes = [];
  usable.forEach((line, i) => {
    const outText = (translated[i] || '').trim();
    if (!outText || outText.toLowerCase() === line.str.trim().toLowerCase()) return;
    // Recuadros gigantes suelen ser varias líneas juntas: dejar el original.
    if (line.h > canvas.height * 0.16 || (line.w > canvas.width * 0.96 && line.h > 40)) return;
    const pad = Math.max(2, Math.round(line.h * 0.16));
    const bx = Math.max(0, Math.floor(line.x - pad));
    const by = Math.max(0, Math.floor(line.y0 - pad));
    const bw = Math.min(canvas.width - bx, Math.ceil(line.w + pad * 2));
    const bh = Math.min(canvas.height - by, Math.ceil(line.h + pad * 2));
    if (bw <= 2 || bh <= 2) return;
    if (doneBoxes.some((b) => {
      const ix = Math.max(0, Math.min(bx + bw, b.x + b.w) - Math.max(bx, b.x));
      const iy = Math.max(0, Math.min(by + bh, b.y + b.h) - Math.max(by, b.y));
      return ix * iy > 0.3 * Math.min(bw * bh, b.w * b.h);
    })) return;
    const bg = eraseBox(ctx, bx, by, bw, bh);
    if (!bg) return; // fondo texturado: conservar el original intacto
    const ink = inkColor(ctx, bx, by, bw, bh, bg);
    const color = ink.color && Math.abs(lum(ink.color) - lum(bg)) > 0.22
      ? toHex(ink.color)
      : (lum(bg) < 0.5 ? '#ffffff' : '#111111');
    const headline = isMostlyUpper(line.str) && line.h >= 24;
    const bold = headline || isMostlyUpper(outText) || ink.ratio > 0.22;
    const shadow = lum(color) > 0.8 && lum(bg) < 0.65;
    ctx.save();
    ctx.beginPath();
    ctx.rect(bx, by, bw, bh);
    ctx.clip();
    drawFitted(ctx, outText, line.x, line.y0, Math.min(canvas.width - line.x, Math.max(line.w, bw)), bh,
      line.h * (bold ? 1.3 : 1.15), color, bold, shadow, headline);
    ctx.restore();
    doneBoxes.push({ x: bx, y: by, w: bw, h: bh });
    painted++;
  });

  // Si ningún renglón era seguro de repintar, devolver la imagen original intacta.
  showOcrStatus('OCR 100%', 100);
  setTimeout(hideOcrStatus, 900);
  return { canvas: out, text: translated.filter(Boolean).join('\n') };
  } catch (e) {
    hideOcrStatus();
    throw e;
  }
}
