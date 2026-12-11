// La rama de "renglón por renglón" tampoco debe unir celdas de columnas distintas.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const code = readFileSync(new URL('../../V14/image-engine.js', import.meta.url), 'utf8');
const ctx = vm.createContext({ window: {}, document: {}, console });
vm.runInContext(code + ';this.n = ImageEngine.normalizeOcrLines;this.d = ImageEngine.detectColumns;this.c = ImageEngine.columnOf;this.u = ImageEngine.shouldUseLineBlocks;', ctx);

const fx = JSON.parse(readFileSync(new URL('./fixtures/medical-table-lines.json', import.meta.url), 'utf8'));
const starts = ctx.d(fx.words, 1000);
assert.equal(starts.length, 5, 'debe detectar 5 columnas');
assert.equal(ctx.u(ctx.n(fx.lines, fx.words), 1280), true, 'el documento debe entrar en la rama de renglones');

const out = ctx.n(fx.lines, fx.words);
// Cada renglón normalizado debe caber en una sola columna (ancho máximo ~200 px).
// Se excluyen títulos y notas al pie, que son anchos a propósito.
const cross = out.filter((w) => w.y0 > 120 && w.y0 < 1200 && w.x > 120 && w.x < 1200 && w.w > 215 && w.w < 550);
console.log('renglones OCR:', fx.lines.length, '| normalizados:', out.length,
  '| que cruzan columna:', cross.length);
for (const w of cross.slice(0, 6)) console.log('  x=' + Math.round(w.x) + ' w=' + Math.round(w.w) + ' | ' + w.str.slice(0, 90));
assert.equal(cross.length, 0, 'normalizeOcrLines mezcla columnas');
