import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const code = readFileSync(new URL('./image-engine.js', import.meta.url), 'utf8');
const context = vm.createContext({ window: {}, document: {}, console });
vm.runInContext(code, context);

const paragraph = (str, y0, y1) => {
  const word = { str, x: 40, y0, y1, w: 240, h: y1 - y0 };
  return {
    items: [word], x: 40, x1: 280, y0, y1, h: word.h, maxH: word.h,
    lines: [{ x: 40, x1: 280 }],
  };
};

const {
  mergeOverlappingParagraphs,
  canvasToBlob,
  normalizeImageOutputType,
  preserveTextLineBlocks,
  translatedImageName,
} = context.ImageEngine;
const documentLines = [
  paragraph('VÍENE EN LAS NOTICIAS-', 900, 930),
  paragraph('- Universo paralelo', 938, 968),
  paragraph('- Sorpresa de agosto revelada', 976, 1006),
];

assert.equal(
  mergeOverlappingParagraphs(documentLines).length,
  3,
  'a heading and neighboring list items must remain separate'
);

const lineBlocks = preserveTextLineBlocks([
  { str: 'First line', x: 10, y0: 20, y1: 30, w: 60, h: 10 },
  { str: 'Second line', x: 10, y0: 34, y1: 44, w: 70, h: 10 },
]);
assert.equal(lineBlocks.length, 2, 'each OCR line must remain its own drawing block');
assert.deepEqual(Array.from(lineBlocks, (block) => block.items[0].str), ['First line', 'Second line']);

assert.equal(normalizeImageOutputType('image/jpeg'), 'image/jpeg');
assert.equal(normalizeImageOutputType('image/webp'), 'image/webp');
assert.equal(normalizeImageOutputType('image/gif'), 'image/png');
assert.equal(translatedImageName('news1.jpeg', 'image/jpeg'), 'news1.jpeg');
assert.equal(translatedImageName('news1.gif', 'image/png'), 'news1.png');
let requestedType = '';
const blob = await canvasToBlob({
  toBlob(callback, type) {
    requestedType = type;
    callback({ type });
  },
}, 'image/jpeg');
assert.equal(requestedType, 'image/jpeg');
assert.equal(blob.type, 'image/jpeg');

console.log('layout.test OK');
