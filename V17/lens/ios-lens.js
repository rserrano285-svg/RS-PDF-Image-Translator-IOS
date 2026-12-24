/**
 * Adaptador de Google Lens para la PWA iOS.
 * Motor: bropines/chrome-lens-userscript (MIT), ver LICENSE en esta carpeta.
 * Habla directamente con lensfrontend-pa.googleapis.com/v1/crupload desde Safari,
 * sin Python ni servidor intermedio.
 */

import { setTransport, callLens, encodeForUpload, renderToCanvas } from './engine.js';

const API_KEY = 'AIzaSyDr2UxVnv_U85AbhhY8XSHSIavUW0DC-sY';

let initialized = false;
let lastResponse = null;

function redact(text) {
  return String(text || '')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[CLAVE_OCULTA]')
    .replace(/(api[_-]?key|key)\s*[=:]\s*[^\s&"']+/gi, '$1=[OCULTA]');
}

function showDiag(status, contentType, preview, extra = '') {
  let box = document.getElementById('lens-diag');
  if (!box) {
    box = document.createElement('div');
    box.id = 'lens-diag';
    box.style.cssText = 'position:fixed;top:8px;left:8px;right:8px;z-index:99999;background:#3b0d0d;color:#ffdada;border:1px solid #ff6b6b;border-radius:10px;padding:10px 12px;font:12px/1.4 ui-monospace,Menlo,monospace;white-space:pre-wrap;word-break:break-all;box-shadow:0 8px 24px rgba(0,0,0,.4)';
    (document.body || document.documentElement).appendChild(box);
  }
  box.style.display = 'block';
  box.textContent = redact(`Diagnóstico Lens\nHTTP: ${status}\nContent-Type: ${contentType}\nInicio: ${preview}${extra ? '\n' + extra : ''}`);
}

function clearDiag() {
  const box = document.getElementById('lens-diag');
  if (box) box.style.display = 'none';
}

function recordFailure(e) {
  if (lastResponse) {
    showDiag(lastResponse.status, lastResponse.contentType || '(vacío)', lastResponse.preview || '(vacío)', e?.message || '');
  } else {
    showDiag('sin respuesta', '(ninguno)', '(ninguno)', e?.message || 'Error de red / CORS');
  }
}

export function lensInit() {
  if (initialized) return;
  setTransport({
    async post({ url, headers, body, timeoutMs }) {
      let r;
      try {
        r = await fetch(url, {
          method: 'POST',
          headers,
          body,
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (e) {
        lastResponse = null;
        showDiag('sin respuesta', '(ninguno)', '(ninguno)', 'Load failed / CORS: ' + (e?.message || e));
        throw e;
      }
      const bytes = new Uint8Array(await r.arrayBuffer());
      const preview = new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(0, 160)).replace(/[\x00-\x1f]/g, ' ').trim();
      lastResponse = { status: r.status, contentType: r.headers.get('content-type') || '', preview: preview || '(binario/vacío)' };
      if (!r.ok) showDiag(r.status, lastResponse.contentType, lastResponse.preview);
      return {
        status: r.status,
        bytes,
        contentType: r.headers.get('content-type') || '',
      };
    },
    async get(url, timeoutMs) {
      const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      return {
        status: r.status,
        bytes: new Uint8Array(await r.arrayBuffer()),
        contentType: r.headers.get('content-type') || '',
      };
    },
  });
  initialized = true;
}

function lensOptions(from = '', to = '') {
  return {
    targetLang: to,
    sourceLang: from === 'auto' ? '' : from,
    ocrLang: '',
    region: 'US',
    timeZone: 'America/New_York',
    apiKey: API_KEY,
    timeoutMs: 60000,
    maxArea: 1500000,
    maxSide: 1600,
    jpegQuality: 0.4,
  };
}

const RENDER_OPTIONS = {
  fontFamily: '',
  fontWeight: 400,
  textColor: '',
  outlineColor: '',
  fillColor: '',
  drawBackground: true,
  patchPadding: 1,
  verticalText: 'auto',
  minReadablePx: 12,
  supersample: 1,
  maxCanvasSide: 3200,
};

/** OCR puro con coordenadas en píxeles, compatible con window.__iosOcr. */
export async function lensOcrCanvas(canvas, options = {}) {
  lensInit();
  clearDiag();
  const settings = lensOptions(options.source || '', '');
  const prepared = await encodeForUpload(canvas, settings);
  let result;
  try {
    result = await callLens(prepared, settings);
  } catch (e) {
    recordFailure(e);
    throw e;
  } finally {
    prepared.release?.();
  }
  const lines = [];
  const words = [];
  const box = (g) => {
    if (!g) return { x0: 0, y0: 0, x1: canvas.width / 2, y1: 12 };
    return {
      x0: Math.max(0, (g.cx - g.w / 2) * canvas.width),
      y0: Math.max(0, (g.cy - g.h / 2) * canvas.height),
      x1: Math.min(canvas.width, (g.cx + g.w / 2) * canvas.width),
      y1: Math.min(canvas.height, (g.cy + g.h / 2) * canvas.height),
    };
  };
  for (const paragraph of result.ocr || []) {
    for (const line of paragraph.lines || []) {
      const b = box(line.geometry);
      const str = (line.text || '').replace(/\s+/g, ' ').trim();
      if (str) lines.push({ str, x: b.x0, y: b.y1, w: Math.max(1, b.x1 - b.x0), h: Math.max(1, b.y1 - b.y0) });
      for (const word of line.words || []) {
        const s = (word.text || '').replace(/\s+/g, ' ').trim();
        if (!s) continue;
        const wb = box(word.geometry || line.geometry);
        words.push({
          str: s,
          x: wb.x0,
          y0: wb.y0,
          y1: wb.y1,
          w: Math.max(1, wb.x1 - wb.x0),
          h: Math.max(1, wb.y1 - wb.y0),
          confidence: 100,
        });
      }
    }
  }
  return { text: lines.map((l) => l.str).join('\n'), lines, words };
}

/** Traduce y dibuja sobre una copia del canvas conservando el tamaño original. */
export async function lensRenderCanvas(canvas, to, from = '') {
  lensInit();
  clearDiag();
  const settings = lensOptions(from, to);
  const prepared = await encodeForUpload(canvas, settings);
  let result;
  try {
    result = await callLens(prepared, settings);
  } catch (e) {
    recordFailure(e);
    throw e;
  } finally {
    prepared.release?.();
  }
  if (!result.blocks?.length) {
    showDiag(lastResponse?.status ?? 'OK', lastResponse?.contentType ?? '(vacío)', lastResponse?.preview ?? '(vacío)', 'Google Lens no encontró texto traducible.');
    throw new Error('Google Lens no encontró texto traducible.');
  }
  const out = await renderToCanvas(
    canvas,
    canvas.width,
    canvas.height,
    result.blocks,
    RENDER_OPTIONS,
    canvas.width
  );
  return { canvas: out, text: result.blocks.map((b) => b.translation).join('\n') };
}
