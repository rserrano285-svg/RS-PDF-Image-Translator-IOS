export type Lang = string;

declare global {
  interface Window { __iosTranslate?: (text: string, to: string) => Promise<string>; }
}

export async function translateText(text: string, to: Lang): Promise<string> {
  if (!window.__iosTranslate) throw new Error('Traductor no disponible en la PWA');
  return window.__iosTranslate(text, to);
}
