// Se descarta el texto del escudo y se calcula la inclinación de cada línea.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const code = readFileSync(new URL('./image-engine.js', import.meta.url), 'utf8');
const ctx = vm.createContext({ window: {}, document: {}, console });
vm.runInContext(code + ';this.f = ImageEngine.fuseSplitWords;this.c = ImageEngine.isCrestText;this.a = ImageEngine.lineAngle;', ctx);
const { f: fuse, c: crest, a: angle } = ctx;

const w = (str, x, y0, h = 40, width = str.length * 10) => ({ str, x, y0, y1: y0 + h, w: width, h });

// El texto del escudo (pequeño, aislado y arriba) se descarta; el título se conserva.
const small = [w('CITY', 280, 210, 30), w('18', 199, 115, 20), w('94', 423, 158, 20)];
const title = [w('MANCHESTER', 20, 310, 60), w('CITY', 350, 310, 60)];
assert.equal(crest(small[0], [...small, ...title], 554), true);
assert.equal(crest(title[1], [...small, ...title], 554), false);

// Inclinación: 0 si es horizontal, valor positivo/negativo si la línea sube/baja.
assert.equal(angle([w('FO', 0, 100), w('UND', 100, 100)]), 0);
assert.ok(angle([w('FO', 0, 110), w('UND', 100, 90)]) < -0.1);
assert.ok(angle([w('FO', 0, 90), w('UND', 100, 110)]) > 0.1);
assert.ok(Math.abs(angle([w('A', 0, 110), w('B', 100, 0)])) <= 0.35);
assert.equal(angle([w('The', 0, 0), w('FDIC', 100, 80)], 2), 0, 'a multi-line paragraph must not be rotated as one line');

// La fusión de trozos sigue funcionando.
assert.equal(fuse([w('CHARG', 0, 0), w('ES', 58, 0)]).map((o) => o.str).join(' '), 'CHARGES');
assert.equal(fuse([w('FOUND', 0, 0), w('GUILTY', 70, 0)]).map((o) => o.str).join(' '), 'FOUND GUILTY');

console.log('poster-format.test OK');
