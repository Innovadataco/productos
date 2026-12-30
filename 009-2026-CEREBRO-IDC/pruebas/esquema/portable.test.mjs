// S10: portabilidad estática de sitio/esquema/*.mjs (corre igual en Node y en el navegador).
// Cada patrón prohibido tiene un control positivo: se prueba que el detector lo ve.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const DIR = new URL('../../sitio/esquema/', import.meta.url);

/** Código sin comentarios ni contenido de cadenas (las comillas se conservan). */
function soloCodigo(fuente) {
  return fuente
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/'(?:[^'\\\n]|\\.)*'/g, "''")
    .replace(/"(?:[^"\\\n]|\\.)*"/g, '""');
}

const PROHIBIDOS = [
  ['node:', /node:/], ['require(', /\brequire\s*\(/], ['process', /\bprocess\b/], ['Buffer', /\bBuffer\b/],
  ['window', /\bwindow\b/], ['document', /\bdocument\b/], ['innerHTML', /innerHTML/],
  ['eval(', /\beval\s*\(/], ['Function(', /\bFunction\s*\(/], ['import()', /\bimport\s*\(/],
  ['reloj', /\bDate\b/], ['azar', /Math\.random/], ['consola', /\bconsole\b/], ['red', /\bfetch\s*\(/],
];

/** Hallazgos sobre el texto crudo del archivo (para `node:` y los imports, que van en cadenas). */
function hallazgosCrudos(fuente) {
  const sinComentarios = fuente.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const hallazgos = [];
  if (/node:/.test(sinComentarios)) hallazgos.push('node:');
  for (const m of sinComentarios.matchAll(/\bfrom\s+'([^']*)'/g)) {
    if (!/^\.\/[a-z0-9-]+\.mjs$/.test(m[1])) hallazgos.push(`import no relativo .mjs: ${m[1]}`);
  }
  if (/\bimport\s+'/.test(sinComentarios)) hallazgos.push('import sin from');
  return hallazgos;
}

/** Hallazgos sobre el código sin comentarios ni cadenas. */
function hallazgosCodigo(fuente) {
  const codigo = soloCodigo(fuente);
  const hallazgos = PROHIBIDOS.filter(([nombre, re]) => nombre !== 'node:' && re.test(codigo)).map(([n]) => n);
  if (/^(export\s+)?(let|var)\s/m.test(codigo)) hallazgos.push('let/var de módulo');
  if (/\b(for\s*\([^)]*\sin\s|\sin\s+[A-Za-z_$])/.test(codigo.replace(/\bimport\b/g, ''))) hallazgos.push('operador in');
  for (const m of codigo.matchAll(/(?:^|[=(,:?!&|{};[]|=>|\breturn|\btypeof)\s*\/((?:[^/\n\\]|\\.)+)\/([a-z]*)/gm)) {
    if (/\\[dDwWsSbB]/.test(m[1])) hallazgos.push(`clase abreviada en /${m[1]}/`);
    if (m[2].includes('g')) hallazgos.push(`bandera g en /${m[1]}/`);
    if (m[2].includes('y')) hallazgos.push(`bandera y en /${m[1]}/`);
  }
  return hallazgos;
}

const hallazgos = (fuente) => [...hallazgosCrudos(fuente), ...hallazgosCodigo(fuente)];

const archivos = readdirSync(DIR).filter((n) => n.endsWith('.mjs')).sort();

test('portable: sitio/esquema/ tiene exactamente los módulos del contrato (los cuatro de la foto y los del monitor) y nada más', () => {
  assert.deepEqual(readdirSync(DIR).sort(), [
    'delta.mjs', 'esquema.mjs', 'fecha-bogota.mjs', 'herramientas.mjs', 'json-estricto.mjs', 'marcas.mjs', 'monitor-esquema.mjs', 'texto-seguro.mjs', 'validar-monitor-nucleo.mjs', 'validar-monitor.mjs', 'validar-por-rol.mjs', 'validar.mjs',
  ]);
});

for (const nombre of archivos) {
  test(`portable: ${nombre} no usa nada propio de Node ni del navegador`, () => {
    const fuente = readFileSync(new URL(nombre, DIR), 'utf8');
    assert.deepEqual(hallazgos(fuente), []);
  });

  test(`portable: ${nombre} tiene cabecera en español y menos de 400 líneas`, () => {
    const fuente = readFileSync(new URL(nombre, DIR), 'utf8');
    assert.ok(fuente.startsWith('//'), 'cabecera de comentario');
    assert.ok(fuente.split('\n').length < 400);
    assert.ok(!fuente.includes('\t'), 'sangría con espacios');
  });
}

test('control positivo: el detector ve cada patrón prohibido', () => {
  const malos = {
    'node:': "import { x } from 'node:fs';",
    'import no relativo .mjs: lodash': "import x from 'lodash';",
    'import no relativo .mjs: ./otro.js': "import x from './otro.js';",
    'require(': 'const x = require("a");',
    process: 'const x = process.env;',
    Buffer: 'const x = Buffer.from("a");',
    window: 'const x = window.location;',
    document: 'const x = document.body;',
    innerHTML: 'x.innerHTML = y;',
    'eval(': 'eval("1");',
    'Function(': 'new Function("return 1")();',
    'import()': 'await import("./a.mjs");',
    reloj: 'const t = new Date();',
    azar: 'const t = Math.random();',
    consola: 'console.log(1);',
    red: 'fetch("/a");',
    'let/var de módulo': 'let estado = 0;\nexport function f() {}',
    'operador in': 'const ok = clave in datos;',
    'clase abreviada en /[\\d]+/': 'const RE = /[\\d]+/;',
    'bandera g en /a/': 'const RE = /a/g;',
    'bandera y en /a/': 'const RE = /a/y;',
  };
  for (const [esperado, fuente] of Object.entries(malos)) {
    assert.ok(hallazgos(fuente).includes(esperado), `no vio ${esperado}: ${JSON.stringify(hallazgos(fuente))}`);
  }
  const limpios = ["import { a } from './a.mjs';", 'const RE = /^[0-9]+$/;', '  let i = 0;', '// process document\nconst x = 1;',
    'const s = "process window";', '/* require(x) */ const y = 2;', 'for (const x of lista) f(x);'];
  for (const fuente of limpios) assert.deepEqual(hallazgos(fuente), [], fuente);
});

test('control positivo: el detector de regex ve el literal en cualquier contexto', () => {
  const casos = [
    ['const f = (x) => /\\d+/.test(x);', 'clase abreviada en /\\d+/'],
    ['const f = (x) => { return /a/g.test(x); };', 'bandera g en /a/'],
    ['const f = (x) => /^\\w+$/y.test(x);', 'bandera y en /^\\w+$/'],
    ['const f = (x) => /^\\w+$/y.test(x);', 'clase abreviada en /^\\w+$/'],
    ['const t = typeof /a/g;', 'bandera g en /a/'],
    ['const l = [/\\s/];', 'clase abreviada en /\\s/'],
    ['f(/a/g);', 'bandera g en /a/'],
    ['const ok = a && /\\bx/.test(b);', 'clase abreviada en /\\bx/'],
    ['const ok = a ? /a/g : null;', 'bandera g en /a/'],
    ['return/a/g.test(x);', 'bandera g en /a/'],
  ];
  for (const [fuente, esperado] of casos) {
    assert.ok(hallazgos(fuente).includes(esperado), `no vio ${esperado} en ${fuente}: ${JSON.stringify(hallazgos(fuente))}`);
  }
  for (const limpio of ['const f = (x) => /^[0-9]+$/.test(x);', 'const m = a / b / c;', 'return /^[a-z]+$/.test(x);',
    'const r = (a + b) / 2 / (c + d);']) {
    assert.deepEqual(hallazgos(limpio), [], limpio);
  }
});
