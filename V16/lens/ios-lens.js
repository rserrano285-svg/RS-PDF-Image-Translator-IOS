/**
 * Adaptador de Google Lens para la PWA iOS.
 * Motor: bropines/chrome-lens-userscript (MIT), ver LICENSE en esta carpeta.
 * Habla directamente con lensfrontend-pa.googleapis.com/v1/crupload desde Safari,
 * sin Python ni servidor intermedio.
 * 
 * NOTA de seguridad: La API key debe ser rotada periódicamente.
 * Para rotar: https://console.cloud.google.com/apis/credentials
 */

import { setTransport, callLens, encodeForUpload, renderToCanvas } from './engine.js';

// API Key de Google Lens - ROTAR periodicamente por seguridad
// Si esta clave es comprometida, revocar inmediatamente en Google Cloud Console
// y generar una nueva en: https://console.cloud.google.com/apis/credentials
const API_KEY = 'AIzaSyAb8RN6JzO4aNs_Np8umDTIm-pIv9MIIrW_JkPFih2pbZlnQk0A';

let initialized = false;
export function lensInit() {
  if (initialized) return;
  setTransport({
    async post({ url, headers, body, timeoutMs }) {
      const r = await fetch(url, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
      return {
        status: r.status,
        bytes: new Uint8Array(await r.arrayBuffer()),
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
  const settings = lensOptions(options.source || '', '');
  const prepared = await encodeForUpload(canvas, settings);
  let result;
  try {
    result = await callLens(prepared, settings);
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
  const settings = lensOptions(from, to);
  const prepared = await encodeForUpload(canvas, settings);
  let result;
  try {
    result = await callLens(prepared, settings);
  } finally {
    prepared.release?.();
  }
  if (!result.blocks?.length) throw new Error('Google Lens no encontró texto traducible.');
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
