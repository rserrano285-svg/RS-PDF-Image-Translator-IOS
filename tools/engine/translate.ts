export type Lang = string;

declare global {
  interface Window { __iosTranslate?: (text: string, to: string) => Promise<string>; }
}

export async function translateLines(lines: string[], to: Lang): Promise<string[]> {
  const translated = [...lines];
  let nextIndex = 0;
  const concurrency = Math.min(4, lines.length);
  const workers = Array.from({ length: concurrency }, async () => {
    while (nextIndex < lines.length) {
      const index = nextIndex;
      nextIndex += 1;
      if (!lines[index].trim()) continue;
      translated[index] = await translateText(lines[index], to);
    }
  });
  await Promise.all(workers);
  return translated;
}

export async function translateText(text: string, to: Lang): Promise<string> {
  if (!window.__iosTranslate) throw new Error('Traductor no disponible en la PWA');
  return window.__iosTranslate(text, to);
}
