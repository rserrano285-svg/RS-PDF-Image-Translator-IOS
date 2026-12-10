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
  normalizeOcrLines,
  preserveTextLineBlocks,
  shouldUseLineBlocks,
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

const screenshotLines = Array.from({ length: 15 }, (_, index) => ({
  str: `Text row ${index}`,
  x: 140,
  y0: 50 + index * 58,
  y1: 92 + index * 58,
  w: 500,
  h: 42,
}));
assert.equal(shouldUseLineBlocks(screenshotLines, 1136), true, 'text-heavy screenshots must be translated line by line');
assert.equal(shouldUseLineBlocks(screenshotLines.slice(0, 11), 1136), false, 'short posters must keep the existing image-text path');
assert.equal(shouldUseLineBlocks(screenshotLines.slice(0, 8), 1136, 6), true, 'social screenshots use lines even when OCR misses some rows');

const correctedLine = normalizeOcrLines(
  [{ str: '| The FDIC Board of Directors', x: 24, y: 58, w: 667, h: 41 }],
  [
    { str: '|', x: 24, y0: 58, y1: 91, w: 96, h: 33, confidence: 95 },
    { str: 'The', x: 145, y0: 58, y1: 91, w: 71, h: 33, confidence: 95 },
    { str: 'FDIC', x: 232, y0: 60, y1: 91, w: 91, h: 31, confidence: 97 },
    { str: 'Board', x: 338, y0: 58, y1: 91, w: 111, h: 33, confidence: 96 },
    { str: 'of', x: 464, y0: 58, y1: 91, w: 38, h: 33, confidence: 97 },
    { str: 'Directors', x: 516, y0: 59, y1: 91, w: 175, h: 32, confidence: 96 },
  ]
)[0];
assert.equal(correctedLine.str, 'The FDIC Board of Directors');
assert.equal(correctedLine.x, 145, 'the erase box must not overlap the profile logo');
assert.equal(correctedLine.drawX, 145, 'the translated line must begin at the first real word');

const recoveredHeadline = normalizeOcrLines(
  [{ str: 'RuleImplementing', x: 234, y: 856, w: 278, h: 43 }],
  [
    { str: 'RuleImplementing', x: 234, y0: 856, y1: 899, w: 278, h: 43, confidence: 24 },
  ]
)[0];
assert.equal(recoveredHeadline.str, 'Rule Implementing');
assert.equal(recoveredHeadline.x, 234, 'low-confidence title words must not be dropped when the OCR line confirms them');

const shiftedPosterHeadline = normalizeOcrLines(
  [{ str: 'ww FDIC Board', x: 146, y: 758, w: 301, h: 43 }],
  [
    { str: 'ww', x: 146, y0: 778, y1: 801, w: 70, h: 23, confidence: 72 },
    { str: 'FDIC', x: 234, y0: 760, y1: 792, w: 90, h: 32, confidence: 93 },
    { str: 'Board', x: 335, y0: 758, y1: 791, w: 112, h: 33, confidence: 96 },
  ]
)[0];
assert.equal(shiftedPosterHeadline.str, 'FDIC Board');
assert.equal(shiftedPosterHeadline.x, 234, 'the erase box must start at the headline, not at stray OCR text');
assert.equal(shiftedPosterHeadline.drawX, 234, 'the headline translation must stay inside its text panel');

const rightAnchoredLine = normalizeOcrLines(
  [{ str: 'the GENIUS Act', x: 145, y: 904, w: 384, h: 33 }],
  [
    { str: 'the', x: 145, y0: 904, y1: 937, w: 75, h: 33, confidence: 38 },
    { str: 'GENIUS', x: 308, y0: 906, y1: 938, w: 122, h: 32, confidence: 96 },
    { str: 'Act', x: 468, y0: 906, y1: 937, w: 61, h: 31, confidence: 95 },
  ]
)[0];
assert.equal(rightAnchoredLine.x, 308, 'the erase box must avoid the mislocated leading word');
assert.equal(rightAnchoredLine.drawX, 308, 'a mislocated low-confidence word must not pull the translation out of the panel');

const alignedPosterLines = normalizeOcrLines(
  [
    { str: 'FDIC Board', x: 234, y: 758, w: 213, h: 43 },
    { str: 'Approves Final', x: 234, y: 807, w: 272, h: 43 },
    { str: 'Rule Implementing', x: 234, y: 856, w: 278, h: 43 },
    { str: 'the GENIUS Act', x: 145, y: 904, w: 384, h: 33 },
  ],
  [
    { str: 'FDIC', x: 234, y0: 760, y1: 792, w: 90, h: 32, confidence: 93 },
    { str: 'Board', x: 335, y0: 758, y1: 791, w: 112, h: 33, confidence: 96 },
    { str: 'Approves', x: 234, y0: 809, y1: 840, w: 163, h: 31, confidence: 95 },
    { str: 'Final', x: 412, y0: 807, y1: 840, w: 94, h: 33, confidence: 96 },
    { str: 'RuleImplementing', x: 234, y0: 856, y1: 899, w: 278, h: 43, confidence: 24 },
    { str: 'the', x: 145, y0: 904, y1: 937, w: 75, h: 33, confidence: 38 },
    { str: 'GENIUS', x: 308, y0: 906, y1: 938, w: 122, h: 32, confidence: 96 },
    { str: 'Act', x: 468, y0: 906, y1: 937, w: 61, h: 31, confidence: 95 },
  ]
);
assert.equal(alignedPosterLines[3].x, 234, 'a mislocated leading word must align with the poster heading rows');
assert.equal(alignedPosterLines[3].drawX, 234, 'the full translation must start at the shared heading anchor');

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
