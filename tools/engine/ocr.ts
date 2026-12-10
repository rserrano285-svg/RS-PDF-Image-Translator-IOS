export interface OcrLine { str: string; x: number; y: number; w: number; h: number; }
export interface OcrWord {
  str: string; x: number; y0: number; y1: number; w: number; h: number; confidence?: number;
}
export interface OcrResult { text: string; lines: OcrLine[]; words: OcrWord[]; }

declare global {
  interface Window { __iosOcr?: (canvas: HTMLCanvasElement, options?: { psm?: string; source?: string }) => Promise<OcrResult>; }
}

export async function ocrImage(
  image: Blob | HTMLCanvasElement,
  options?: { psm?: string; source?: string }
): Promise<OcrResult> {
  if (!window.__iosOcr) throw new Error('OCR no disponible en la PWA');
  return window.__iosOcr(image as HTMLCanvasElement, options);
}
