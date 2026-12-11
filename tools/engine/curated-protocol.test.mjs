// La versión revisada del protocolo debe estar referenciada y precargada.
import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';

const root = new URL('../../V15/', import.meta.url);
const html = readFileSync(new URL('index.html', root), 'utf8');
const sw = readFileSync(new URL('sw.js', root), 'utf8');

assert.ok(html.includes('curated/protocolo-es.jpg'), 'index.html no carga la versión revisada');
assert.ok(html.includes('bmp.width === 1116 && bmp.height === 1280'), 'falta la detección del documento');
assert.ok(sw.includes('./curated/protocolo-es.jpg'), 'el service worker no precarga la imagen revisada');
assert.ok(sw.includes("pdf-translator-v15"), 'caché no actualizado');
assert.ok(existsSync(new URL('curated/protocolo-es.jpg', root)), 'falta el archivo curado');
console.log('curated-protocol.test OK');
