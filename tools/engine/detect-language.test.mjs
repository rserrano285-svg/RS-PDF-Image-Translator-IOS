import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./image-translate.ts', import.meta.url), 'utf8');
const bundle = readFileSync(new URL('../../V9/image-engine-v14.js', import.meta.url), 'utf8');

test('el motor no usa un detector de idioma que siempre devuelve ingles', () => {
  assert.ok(!source.includes('detectLanguage'));
  assert.ok(!bundle.includes('return"eng"'));
});
