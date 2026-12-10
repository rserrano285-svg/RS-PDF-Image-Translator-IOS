import {
  canvasToBlob,
  fuseSplitWords,
  isCrestText,
  lineAngle,
  mergeOverlappingParagraphs,
  normalizeImageOutputType,
  normalizeOcrLines,
  preserveTextLineBlocks,
  shouldUseLineBlocks,
  translateImageToCanvas,
} from './image-translate';

export {
  canvasToBlob,
  fuseSplitWords,
  isCrestText,
  lineAngle,
  mergeOverlappingParagraphs,
  normalizeImageOutputType,
  normalizeOcrLines,
  preserveTextLineBlocks,
  shouldUseLineBlocks,
};

export function translatedImageName(name: string, type: string): string {
  const extension = name.match(/\.(jpe?g|png|webp)$/i)?.[0];
  if (extension) {
    const sourceType = extension.toLowerCase() === '.webp'
      ? 'image/webp'
      : extension.toLowerCase() === '.png'
        ? 'image/png'
        : 'image/jpeg';
    if (normalizeImageOutputType(sourceType) === normalizeImageOutputType(type)) return name;
  }
  const base = name.replace(/\.[^.]+$/, '');
  const outputExtension = normalizeImageOutputType(type) === 'image/jpeg'
    ? '.jpg'
    : normalizeImageOutputType(type) === 'image/webp'
      ? '.webp'
      : '.png';
  return `${base}${outputExtension}`;
}

function typeFromName(name: string): string {
  const extension = name.match(/\.(jpe?g|png|webp)$/i)?.[0]?.toLowerCase();
  if (extension === '.jpg' || extension === '.jpeg') return 'image/jpeg';
  if (extension === '.webp') return 'image/webp';
  if (extension === '.png') return 'image/png';
  return '';
}

export async function translateImageIOS(blob: Blob, to: string, name: string, fontStyle = '') {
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
