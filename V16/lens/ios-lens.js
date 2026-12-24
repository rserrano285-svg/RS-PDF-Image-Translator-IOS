/**
 * Motor OCR sin API key para la PWA iOS (reemplaza V16/lens/ios-lens.js).
 * Tesseract.js v7 (WASM, 100+ idiomas) + traducción ya existente en index.html.
 * No habla con lensfrontend-pa.googleapis.com: elimina la API key expuesta.
 */

const TESSERACT_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js';

// Códigos de la app -> traineddata de Tesseract
const TESS_LANG = {
  es: 'spa', en: 'eng', fr: 'fra', de: 'deu', it: 'ita', pt: 'por',
  nl: 'nld', pl: 'pol', ru: 'rus', zh: 'chi_sim', ja: 'jpn', ko: 'kor',
  ar: 'ara', tr: 'tur', hi: 'hin', sv: 'swe',
};

let workerPromise = null;
let currentLangs = '';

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
  if (!workerPromise) {
    workerPromise = loadScript(TESSERACT_CDN)
      .then((T) => T.createWorker('eng', 1, {
        logger: (m) => {
          if (m.status === 'loading language traineddata' || m.status === 'recognizing text') {
            const pct = Math.round((m.progress || 0) * 100);
            setProgress(`OCR (${m.status.replace('loading ', 'cargando ')}): ${pct}%`);
          }
        },
      }))
      .catch((e) => { workerPromise = null; throw e; });
  }
  return workerPromise;
}

function setProgress(text) {
  const el = document.getElementById('progress-text');
  const box = document.getElementById('progress');
  if (el && box) {
    box.classList.add('on');
    el.textContent = text;
  }
}

async function ensureLang(code) {
  const lang = TESS_LANG[code] || 'eng';
  if (lang === currentLangs) return;
  const worker = await lensInit();
  if (!currentLangs) currentLangs = 'eng';
  if (lang !== currentLangs) {
    await worker.reinitialize(lang);
    currentLangs = lang;
  }
}

// Aplana la estructura de bloques de Tesseract v7 a {text, lines, words}
function flattenBlocks(blocks, width, height) {
  const lines = [];
  const words = [];
  const walk = (node) => {
    if (!node) return;
    if (node.lines) {
      for (const line of node.lines) {
        const str = (line.text || '').replace(/\s+/g, ' ').trim();
        const b = line.bbox || {};
        const x = b.x0 || 0, y0 = b.y0 || 0, x1 = b.x1 || 0, y1 = b.y1 || 0;
        if (str) lines.push({ str, x, y0, y: y1, w: Math.max(1, x1 - x), h: Math.max(1, y1 - y0) });
        for (const w of line.words || []) {
          const ws = (w.text || '').replace(/\s+/g, ' ').trim();
          if (!ws) continue;
          const wb = w.bbox || {};
          const wx = wb.x0 || 0, wy0 = wb.y0 || 0, wx1 = wb.x1 || 0, wy1 = wb.y1 || 0;
          words.push({
            str: ws, x: wx, y0: wy0, y1: wy1,
            w: Math.max(1, wx1 - wx), h: Math.max(1, wy1 - wy0),
            confidence: w.confidence ?? 100,
          });
        }
      }
    }
    for (const child of node.paragraphs || node.blocks || []) walk(child);
  };
  for (const b of blocks || []) walk(b);
  if (!lines.length && words.length) {
    const byY = new Map();
    for (const w of words) {
      const key = Math.round(w.y0 / Math.max(8, w.h * 0.6));
      if (!byY.has(key)) byY.set(key, []);
      byY.get(key).push(w);
    }
    for (const group of byY.values()) {
      group.sort((a, b) => a.x - b.x);
      const x = Math.min(...group.map((w) => w.x));
      const y0 = Math.min(...group.map((w) => w.y0));
      const y1 = Math.max(...group.map((w) => w.y1));
      lines.push({
        str: group.map((w) => w.str).join(' '),
        x, y0, y: y1,
        w: Math.max(...group.map((w) => w.x + w.w)) - x,
        h: Math.max(1, y1 - y0),
      });
    }
    lines.sort((a, b) => a.y0 - b.y0);
  }
  return { text: lines.map((l) => l.str).join('\n'), lines, words };
}

export async function lensOcrCanvas(canvas, options = {}) {
  const from = options.source && options.source !== 'auto' ? options.source : '';
  // Idioma por defecto: inglés si el destino es español, español en caso contrario
  const to = options.target || document.getElementById('lang')?.value || 'es';
  await ensureLang(from || (to === 'es' ? 'en' : 'es'));
  const worker = await lensInit();
  const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
  return flattenBlocks(data.blocks, canvas.width, canvas.height);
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

function bgColor(ctx, x, y, w, h) {
  const sx = Math.max(0, Math.floor(x)), sy = Math.max(0, Math.floor(y));
  const sw = Math.min(Math.ceil(w), ctx.canvas.width - sx);
  const sh = Math.min(Math.ceil(h), ctx.canvas.height - sy);
  if (sw <= 1 || sh <= 1) return '#ffffff';
  const d = ctx.getImageData(sx, sy, sw, sh).data;
  const buckets = new Map();
  for (let py = 0; py < sh; py += Math.max(1, Math.floor(sh / 12))) {
    for (let px = 0; px < sw; px += Math.max(1, Math.floor(sw / 60))) {
      const i = (py * sw + px) * 4;
      if (d[i + 3] < 200) continue;
      const key = `${d[i] >> 4}-${d[i + 1] >> 4}-${d[i + 2] >> 4}`;
      const b = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
      b.n++; b.r += d[i]; b.g += d[i + 1]; b.b += d[i + 2];
      buckets.set(key, b);
    }
  }
  const best = [...buckets.values()].sort((a, b) => b.n - a.n)[0];
  if (!best) return '#ffffff';
  const hex = (v) => Math.round(v).toString(16).padStart(2, '0');
  return `#${hex(best.r / best.n)}${hex(best.g / best.n)}${hex(best.b / best.n)}`;
}

function drawFitted(ctx, text, x, y, w, h, base, color) {
  const words = text.split(/\s+/).filter(Boolean);
  const layout = (size) => {
    ctx.font = `${size}px Arial, Helvetica, sans-serif`;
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
  let lo = 6, hi = Math.max(6, Math.min(base, 120)), size = 6, rows = [];
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    const r = layout(mid);
    if (r.every((s) => ctx.measureText(s).width <= w) && r.length * mid * 1.1 <= h) {
      size = mid; rows = r; lo = mid;
    } else hi = mid;
  }
  if (!rows.length) { size = lo; rows = layout(size); }
  ctx.fillStyle = color;
  ctx.textBaseline = 'top';
  rows.slice(0, Math.max(1, Math.floor(h / (size * 1.1))))
    .forEach((row, i) => ctx.fillText(row, x, y + i * size * 1.1));
}

export async function lensRenderCanvas(canvas, to, from = '') {
  const ocr = await lensOcrCanvas(canvas, { source: from, target: to });
  const usable = ocr.lines.filter((l) => (l.str.match(/\p{L}/gu) || []).length >= 2);
  if (!usable.length) throw new Error('No se encontró texto legible con OCR.');

  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext('2d');
  ctx.drawImage(canvas, 0, 0);

  // Traducir renglones en lotes paralelos limitados
  const translated = new Array(usable.length);
  let idx = 0;
  await Promise.all(Array.from({ length: Math.min(4, usable.length) }, async () => {
    while (idx < usable.length) {
      const i = idx++;
      try {
        translated[i] = await translate(usable[i].str, to, from);
      } catch (e) {
        translated[i] = usable[i].str;
      }
    }
  }));

  let painted = 0;
  usable.forEach((line, i) => {
    const outText = (translated[i] || '').trim();
    if (!outText || outText === line.str.trim()) return;
    const pad = Math.max(2, Math.round(line.h * 0.15));
    const bx = Math.max(0, Math.floor(line.x - pad));
    const by = Math.max(0, Math.floor(line.y0 - pad));
    const bw = Math.min(canvas.width - bx, Math.ceil(line.w + pad * 2));
    const bh = Math.min(canvas.height - by, Math.ceil(line.h + pad * 2));
    if (bw <= 2 || bh <= 2) return;
    const bg = bgColor(ctx, bx, by, bw, bh);
    ctx.fillStyle = bg;
    ctx.fillRect(bx, by, bw, bh);
    const lum = (parseInt(bg.slice(1, 3), 16) * 0.2126 +
      parseInt(bg.slice(3, 5), 16) * 0.7152 +
      parseInt(bg.slice(5, 7), 16) * 0.0722) / 255;
    drawFitted(ctx, outText, line.x, line.y0, Math.max(20, line.w + line.h), bh, line.h * 1.15,
      lum < 0.5 ? '#ffffff' : '#111111');
    painted++;
  });

  if (!painted) throw new Error('No se pudo traducir ningún renglón. Revisa el idioma y la conexión.');
  return { canvas: out, text: translated.filter(Boolean).join('\n') };
}
