// Tabla densa: ningún párrafo del cuerpo debe cruzar de una columna a otra.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const code = readFileSync(new URL('../../V14/image-engine.js', import.meta.url), 'utf8');
const ctx = vm.createContext({ window: {}, document: {}, console });
vm.runInContext(code + ';this.g = ImageEngine.groupWordLines;this.m = ImageEngine.mergeOverlappingParagraphs;this.d = ImageEngine.detectColumns;this.c = ImageEngine.columnOf;', ctx);

const words = JSON.parse(readFileSync(new URL('./fixtures/medical-table-words.json', import.meta.url), 'utf8'));
const starts = ctx.d(words, 1000);
assert.equal(starts.length, 5, 'debe detectar las 5 columnas de la tabla de prueba');
const col = (w) => ctx.c(w, starts);

const grouped = ctx.g(words);
const paragraphs = ctx.m(grouped);
const mixed = (ps) => ps.filter((p) => new Set(p.items.map(col)).size > 1);
console.log('palabras:', words.length, '| columnas:', starts.map((x) => Math.round(x)).join(', '),
  '| párrafos:', paragraphs.length, '| cruzados en el cuerpo:', mixed(paragraphs).filter((p) => p.y0 > 120 && p.y0 < 1200).length);
assert.equal(mixed(paragraphs).filter((p) => p.y0 > 120 && p.y0 < 1200).length, 0, 'el motor mezcla columnas de la tabla');
