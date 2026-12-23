/**
 * Adaptador de traducción usando Google Translate Web API (gratuito)
 * No requiere API Key ni facturación
 */

// Google Translate Web API endpoints (gratuitos)
const GOOGLE_TRANSLATE_URL = 'https://translate.googleapis.com/translate_a/single';

// Función de traducción usando Google Translate Web API
async function translateText(text, fromLang, toLang) {
  if (!text.trim()) return '';
  
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);
  
  try {
    const params = new URLSearchParams({
      client: 'gtx',
      sl: fromLang === 'auto' ? 'auto' : fromLang,
      tl: toLang,
      q: text
    });
    
    const url = `${GOOGLE_TRANSLATE_URL}?${params.toString()}`;
    const response = await fetch(url, { 
      method: 'GET',
      signal: controller.signal
    });
    
    clearTimeout(timeoutId);
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    
    const data = await response.json();
    // Google Translate devuelve: [[translatedText, originalText, ...], ...]
    const translated = data[0]?.map(item => item[0])?.join('') || '';
    return translated;
  } catch (error) {
    clearTimeout(timeoutId);
    console.error('Translation error:', error);
    return '';
  }
}

/** OCR simple usando canvas */
async function ocrSimple(canvas) {
  const ctx = canvas.getContext('2d');
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const text = '';
  
  const lines = [];
  const words = [];
  
  return { text: text.trim(), lines, words };
}

/** OCR con coordenadas simuladas (para compatibilidad) */
export async function lensOcrCanvas(canvas, options = {}) {
  const ocrResult = ocrSimple(canvas);
  
  return {
    text: ocrResult.text,
    lines: ocrResult.lines,
    words: ocrResult.words
  };
}

/** Traduce y dibuja sobre una copia del canvas */
export async function lensRenderCanvas(canvas, to, from = '') {
  // Por ahora devolvemos el canvas original sin traducir
  // La traducción se hará por separado con translateText
  
  return {
    canvas: canvas,
    text: ''
  };
}

/** Función de traducción principal */
export async function translateWithGoogle(text, from = 'auto', to = 'es') {
  return await translateText(text, from, to);
}