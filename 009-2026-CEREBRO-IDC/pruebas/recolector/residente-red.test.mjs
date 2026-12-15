// El residente no tiene red ni modelos: prueba ESTATICA sobre el texto de sus modulos y de todo lo que importan
// (cerradura transitiva de los imports relativos desde `residente.mjs`).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RECOLECTOR = path.resolve(AQUI, '../../recolector');
const RAIZ_009 = path.resolve(AQUI, '../..');
const ENTRADA = path.join(RECOLECTOR, 'residente.mjs');
const NUEVOS = ['residente', 'candado', 'vigilancia', 'bucle', 'memoria-fuentes', 'contenido'].map((n) => path.join(RECOLECTOR, `${n}.mjs`));
const RED = ['http', 'https', 'http2', 'net', 'dns', 'dns/promises', 'tls', 'dgram', 'cluster', 'worker_threads', 'inspector'];
/** Unicos modulos del grafo que lanzan procesos: la puerta a git y `plutil` (ya existian antes del residente). */
const PUEBLAN_PROCESOS = new Set(['git.mjs', 'despliegues.mjs']);

const RE_ESTATICO = /(?:^|\n)\s*(?:import|export)\s[^'"`]*?from\s*['"]([^'"]+)['"]/g;
const RE_EFECTO = /(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g;
const RE_DINAMICO = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
const RE_REQUIRE = /\brequire\s*\(/;
const RE_FETCH = /(?<![\w.$])(?:fetch|XMLHttpRequest|WebSocket|EventSource)\s*\(/;

const quitarComentarios = (texto) => texto.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const importsDe = (texto) => [RE_ESTATICO, RE_EFECTO, RE_DINAMICO].flatMap((re) => [...texto.matchAll(re)].map((m) => m[1]));
const nombreNode = (espec) => espec.replace(/^node:/, '');

/** Todos los .mjs que alcanza `residente.mjs` por imports relativos. */
function alcanzados() {
  const vistos = new Set();
  const pendientes = [ENTRADA];
  while (pendientes.length > 0) {
    const ruta = pendientes.pop();
    if (vistos.has(ruta)) continue;
    vistos.add(ruta);
    for (const espec of importsDe(quitarComentarios(fs.readFileSync(ruta, 'utf8'))).filter((e) => e.startsWith('.'))) {
      pendientes.push(path.resolve(path.dirname(ruta), espec));
    }
  }
  return [...vistos].sort();
}

test('red: los modulos nuevos existen y el grafo del residente tiene entrada propia', () => {
  for (const ruta of NUEVOS) assert.equal(fs.existsSync(ruta), true, path.basename(ruta));
  const grafo = alcanzados();
  assert.ok(grafo.includes(ENTRADA));
  for (const nombre of ['bucle', 'candado', 'vigilancia', 'memoria-fuentes', 'contenido', 'recolectar', 'config']) {
    assert.ok(grafo.includes(path.join(RECOLECTOR, `${nombre}.mjs`)), nombre);
  }
});

test('red: ni el residente ni nada de lo que importa importa http, https, http2, net, dns, tls ni usa fetch', () => {
  const grafo = alcanzados();
  assert.ok(grafo.length >= NUEVOS.length);
  for (const ruta of grafo) {
    const texto = quitarComentarios(fs.readFileSync(ruta, 'utf8'));
    const nombre = path.relative(RAIZ_009, ruta);
    for (const espec of importsDe(texto)) {
      assert.equal(RED.includes(nombreNode(espec)), false, `${nombre} importa ${espec}`);
    }
    assert.equal(RE_FETCH.test(texto), false, `${nombre} usa fetch/XMLHttpRequest/WebSocket`);
    assert.equal(RE_REQUIRE.test(texto), false, `${nombre} usa require`);
  }
});

test('red: los modulos nuevos no lanzan procesos y solo importan lo que ya usa el recolector', () => {
  for (const ruta of NUEVOS) {
    const texto = quitarComentarios(fs.readFileSync(ruta, 'utf8'));
    const nombre = path.basename(ruta);
    assert.equal(/child_process/.test(texto), false, `${nombre} importa child_process`);
    assert.equal(/\b(?:exec|execFile|spawn|fork)Sync?\s*\(/.test(texto), false, nombre);
  }
});

test('red: en todo el grafo solo git.mjs y despliegues.mjs lanzan procesos (como antes del residente)', () => {
  for (const ruta of alcanzados()) {
    const usa = importsDe(quitarComentarios(fs.readFileSync(ruta, 'utf8'))).some((e) => nombreNode(e) === 'child_process');
    assert.equal(usa, PUEBLAN_PROCESOS.has(path.basename(ruta)), path.basename(ruta));
  }
});

test('red: la prueba sabe ver lo prohibido (control sobre texto inventado)', () => {
  const malo = "import http from 'node:http';\nimport('node:dns');\nconst r = await fetch('x');";
  assert.deepEqual(importsDe(malo).map(nombreNode), ['http', 'dns']);
  assert.equal(RE_FETCH.test(malo), true);
  assert.equal(RE_FETCH.test('const x = obtener(1); // fetch( en un comentario'), true, 'sin quitar comentarios lo vería');
  assert.equal(RE_FETCH.test(quitarComentarios('const x = obtener(1); // fetch( en un comentario')), false);
});
