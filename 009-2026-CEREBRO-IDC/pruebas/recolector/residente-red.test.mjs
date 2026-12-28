// El residente no tiene red ni modelos: prueba ESTATICA sobre el texto de sus modulos y de todo lo que importan
// (cerradura transitiva de los imports relativos desde `residente.mjs`).
// EXCEPCION UNICA (monitor-5): `salud-008.mjs` consulta la ruta de salud de 008 y es el unico modulo que puede importar `https`, `net`, `dns` y `tls`;
// nada mas (ni `http`, `http2`, `dgram`, `child_process`, `fetch`, `require`) y ningun otro archivo del grafo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { conTemporal } from './apoyo/temporal.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RECOLECTOR = path.resolve(AQUI, '../../recolector');
const RAIZ_009 = path.resolve(AQUI, '../..');
const ENTRADA = path.join(RECOLECTOR, 'residente.mjs');
const NUEVOS = ['residente', 'candado', 'vigilancia', 'bucle', 'memoria-fuentes', 'contenido'].map((n) => path.join(RECOLECTOR, `${n}.mjs`));
const RED = ['http', 'https', 'http2', 'net', 'dns', 'dns/promises', 'tls', 'dgram', 'cluster', 'worker_threads', 'inspector'];
/** Unicos modulos del grafo que lanzan procesos: la puerta a git y `plutil` (ya existian antes del residente). */
const MODULO_DE_RED = 'salud-008.mjs';
const RED_PERMITIDA_AL_MODULO = new Set(['https', 'net', 'dns', 'tls']);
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

test('red: ni el residente ni nada de lo que importa importa http, https, http2, net, dns, tls ni usa fetch (salvo salud-008.mjs, acotado)', () => {
  const grafo = alcanzados();
  assert.ok(grafo.length >= NUEVOS.length);
  for (const ruta of grafo) {
    const texto = quitarComentarios(fs.readFileSync(ruta, 'utf8'));
    const nombre = path.relative(RAIZ_009, ruta);
    const permitidas = path.basename(ruta) === MODULO_DE_RED ? RED_PERMITIDA_AL_MODULO : new Set();
    for (const espec of importsDe(texto)) {
      assert.equal(RED.includes(nombreNode(espec)) && !permitidas.has(nombreNode(espec)), false, `${nombre} importa ${espec}`);
    }
    assert.equal(RE_FETCH.test(texto), false, `${nombre} usa fetch/XMLHttpRequest/WebSocket`);
    assert.equal(RE_REQUIRE.test(texto), false, `${nombre} usa require`);
  }
});

test('red: salud-008.mjs esta en el grafo, es el UNICO que importa modulos de red, e importa solo https, net, dns y tls', () => {
  const grafo = alcanzados();
  const modulo = grafo.find((r) => path.basename(r) === MODULO_DE_RED);
  assert.ok(modulo, 'salud-008.mjs esta en el grafo del residente');
  const conRed = grafo.filter((r) => importsDe(quitarComentarios(fs.readFileSync(r, 'utf8'))).some((e) => RED.includes(nombreNode(e))));
  assert.deepEqual(conRed.map((r) => path.basename(r)), [MODULO_DE_RED]);
  const importadas = new Set(importsDe(quitarComentarios(fs.readFileSync(modulo, 'utf8'))).map(nombreNode).filter((e) => RED.includes(e)));
  assert.deepEqual([...importadas].sort(), ['dns', 'https', 'net', 'tls']);
  const texto = quitarComentarios(fs.readFileSync(modulo, 'utf8'));
  for (const prohibido of [/\bfetch\b/, /XMLHttpRequest/, /WebSocket/, /child_process/, /\brequire\s*\(/, /\bimport\s*\(/, /process\.env/, /\bhttp\.request\b/, /\bglobalAgent\b/, /rejectUnauthorized:\s*false/, /NODE_TLS_REJECT_UNAUTHORIZED/]) {
    assert.equal(prohibido.test(texto), false, String(prohibido));
  }
});

test('red: version-008.mjs y el resto del grafo no usan fetch (solo leen la consulta que les da salud-008)', () => {
  for (const ruta of alcanzados().filter((r) => path.basename(r) !== MODULO_DE_RED)) {
    const texto = quitarComentarios(fs.readFileSync(ruta, 'utf8'));
    assert.equal(RE_FETCH.test(texto), false, path.basename(ruta));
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

// ---------------------------------------------------------------- la guardia sobre TODO `recolector/*.mjs` (no solo el grafo del residente)
// Revision de seguridad de monitor-5, B-7: las expresiones regulares del grafo no ven `globalThis.fetch(`, `process.getBuiltinModule('node:https')`,
// `createRequire(...)('node:https')` ni `import(variable)`, y un modulo que el residente no alcanza por imports quedaba sin revisar.
// Sigue siendo un candado contra un descuido, no contra codigo malicioso (que pasa por la revision); por eso mira todos los archivos.

/** Modulos de Node que ningun archivo del recolector importa, salvo las excepciones de abajo (nombre de archivo -> los que puede importar). */
const PROHIBIDOS_EN_TODO = new Set([...RED, 'child_process', 'module']);
const EXCEPCIONES = new Map([
  [MODULO_DE_RED, RED_PERMITIDA_AL_MODULO],
  ...[...PUEBLAN_PROCESOS].map((n) => [n, new Set(['child_process'])]),
]);
/** Lo que, dicho de otra forma, abre la red o carga un modulo sin pasar por un `import` visible. */
const PATRONES_PROHIBIDOS = Object.freeze([
  ['globalThis.fetch(', /\bglobalThis\s*(?:\.\s*fetch|\[\s*['"`]fetch['"`]\s*\])/],
  ['process.getBuiltinModule', /\bgetBuiltinModule\b/],
  ['createRequire', /\bcreateRequire\b/],
  ['process.binding', /\bprocess\s*\.\s*binding\b/],
  ['import() dinamico con variable', /\bimport\s*\(\s*(?!['"])/],
  ['fetch / XMLHttpRequest / WebSocket / EventSource', RE_FETCH],
  ['require(', RE_REQUIRE],
]);

/**
 * Lo que una carpeta de modulos hace de mas: cada violacion es `archivo: motivo`. Las excepciones son por nombre de archivo.
 * @param {string} carpeta
 * @returns {string[]}
 */
function violacionesEn(carpeta) {
  const faltas = [];
  for (const archivo of fs.readdirSync(carpeta).filter((n) => n.endsWith('.mjs')).sort()) {
    const texto = quitarComentarios(fs.readFileSync(path.join(carpeta, archivo), 'utf8'));
    const permitidos = EXCEPCIONES.get(archivo) ?? new Set();
    for (const espec of importsDe(texto)) {
      const nombre = nombreNode(espec);
      if (PROHIBIDOS_EN_TODO.has(nombre) && !permitidos.has(nombre)) faltas.push(`${archivo}: importa ${espec}`);
    }
    for (const [motivo, patron] of PATRONES_PROHIBIDOS) if (patron.test(texto)) faltas.push(`${archivo}: ${motivo}`);
  }
  return faltas;
}

test('red total: ningun archivo de recolector/*.mjs importa red, procesos ni `module` fuera de sus excepciones, ni usa los rodeos conocidos', () => {
  const cuantos = fs.readdirSync(RECOLECTOR).filter((n) => n.endsWith('.mjs')).length;
  assert.ok(cuantos >= 60, `la guardia recorre toda la carpeta (${cuantos} archivos), no un grafo`);
  assert.deepEqual(violacionesEn(RECOLECTOR), []);
});

test('red total: las excepciones son las de siempre (salud-008 con https, net, dns y tls; git y despliegues con child_process) y nada mas', () => {
  assert.deepEqual([...EXCEPCIONES.keys()].sort(), ['despliegues.mjs', 'git.mjs', 'salud-008.mjs']);
  assert.deepEqual([...RED_PERMITIDA_AL_MODULO].sort(), ['dns', 'https', 'net', 'tls']);
  for (const nombre of EXCEPCIONES.keys()) assert.equal(fs.existsSync(path.join(RECOLECTOR, nombre)), true, nombre);
});

const MUTANTES = Object.freeze([
  ['globalThis.fetch(', "export const f = (u) => globalThis.fetch(u);\n"],
  ["globalThis['fetch']", "export const f = (u) => globalThis['fetch'](u);\n"],
  ['process.getBuiltinModule', "export const h = process.getBuiltinModule('node:https');\n"],
  ['createRequire', "import { createRequire } from 'node:fs';\nexport const r = createRequire(import.meta.url);\n"],
  ['process.binding', "export const b = process.binding('tcp_wrap');\n"],
  ['import() con variable', "const m = 'node:https';\nexport const c = () => import(m);\n"],
  ['import() con plantilla', "export const c = (x) => import(`node:${x}`);\n"],
  ['import net', "import net from 'node:net';\nexport default net;\n"],
  ['import tls', "import { connect } from 'node:tls';\nexport default connect;\n"],
  ['import dns', "import dns from 'node:dns';\nexport default dns;\n"],
  ['import http2', "import http2 from 'node:http2';\nexport default http2;\n"],
  ['import dgram', "import dgram from 'node:dgram';\nexport default dgram;\n"],
  ['import child_process', "import { spawn } from 'node:child_process';\nexport default spawn;\n"],
  ['import https', "import https from 'node:https';\nexport default https;\n"],
  ['import node:module', "import { builtinModules } from 'node:module';\nexport default builtinModules;\n"],
  ['import() literal de red', "export const c = () => import('node:https');\n"],
  ['fetch(', "export const f = (u) => fetch(u);\n"],
  ['require(', "export const r = require('node:https');\n"],
]);

test('red total: la guardia ES roja con un modulo falso que use cada patron (mutacion en un temporal, nunca dentro del repo)', async () => {
  for (const [nombre, codigo] of MUTANTES) {
    await conTemporal(async (dir) => {
      assert.equal(dir.startsWith(RAIZ_009), false, 'el temporal esta fuera del repo');
      fs.writeFileSync(path.join(dir, 'falso.mjs'), codigo);
      const faltas = violacionesEn(dir);
      assert.ok(faltas.length > 0 && faltas.every((f) => f.startsWith('falso.mjs: ')), `${nombre}: la guardia debia fallar y dio ${JSON.stringify(faltas)}`);
    });
  }
});

test('red total: la guardia es verde con un modulo limpio, con un import dinamico literal sano y con los patrones solo en comentarios', async () => {
  await conTemporal(async (dir) => {
    fs.writeFileSync(path.join(dir, 'limpio.mjs'), [
      "import fs from 'node:fs';",
      "// globalThis.fetch(x) y process.getBuiltinModule('node:https') en un comentario no cuentan",
      "/* createRequire(import.meta.url) tampoco */",
      "export const cargar = () => import('./otro.mjs');",
      "export default fs;",
      '',
    ].join('\n'));
    assert.deepEqual(violacionesEn(dir), []);
  });
});

test('red total: las excepciones valen solo por su nombre y solo para lo suyo (otro archivo no importa https; salud-008 no lanza procesos; git no abre red)', async () => {
  const casos = [
    ['otro.mjs', "import https from 'node:https';\nexport default https;\n", true],
    ['salud-008.mjs', "import https from 'node:https';\nimport net from 'node:net';\nexport default [https, net];\n", false],
    ['salud-008.mjs', "import { spawn } from 'node:child_process';\nexport default spawn;\n", true],
    ['salud-008.mjs', "import http2 from 'node:http2';\nexport default http2;\n", true],
    ['git.mjs', "import { execFile } from 'node:child_process';\nexport default execFile;\n", false],
    ['git.mjs', "import https from 'node:https';\nexport default https;\n", true],
    ['despliegues.mjs', "import { execFile } from 'node:child_process';\nexport default execFile;\n", false],
    ['otro.mjs', "import { execFile } from 'node:child_process';\nexport default execFile;\n", true],
  ];
  for (const [archivo, codigo, debeFallar] of casos) {
    await conTemporal(async (dir) => {
      fs.writeFileSync(path.join(dir, archivo), codigo);
      assert.equal(violacionesEn(dir).length > 0, debeFallar, `${archivo}: ${codigo.split('\n')[0]}`);
    });
  }
});
