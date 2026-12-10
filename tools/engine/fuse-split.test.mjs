// Une trozos que el OCR parte en una línea ("CHARG" + "ES") sin juntar palabras reales.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const file = new URL('../../V9/image-engine-v16.js', import.meta.url);
const ctx = vm.createContext({ window: {}, document: {}, console });
vm.runInContext(readFileSync(file, 'utf8') + ';this.f = ImageEngine.fuseSplitWords;', ctx);

const w = (str, x) => ({ str, x, y0: 0, y1: 40, w: str.length * 10, h: 40 });
const joined = (a) => ctx.f(a).map((o) => o.str).join(' ');

assert.equal(joined([w('CHARG', 0), w('ES', 58)]), 'CHARGES');
assert.equal(joined([w('FO', 0), w('UND', 25)]), 'FOUND');
assert.equal(joined([w('FOUND', 0), w('GUILTY', 70)]), 'FOUND GUILTY');
assert.equal(joined([w('OUT', 0), w('OF', 45)]), 'OUT OF');
assert.equal(joined([w('UN', 0), w('Y', 30)]), 'UN Y');

console.log('fuse-split.test OK');
