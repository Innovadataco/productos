// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { buscarSumideros, escanearSitio, listarArchivos, REGLAS_JS, REGLAS_HTML, REGLAS_CSS } from './candado.mjs';

const SITIO = fileURLToPath(new URL('../../sitio/', import.meta.url));

test('el sitio publicado no tiene ningún sumidero y se escanea más de un archivo', () => {
  const r = escanearSitio(SITIO);
  assert.ok(r.archivos > 3, `${r.archivos} archivos`);
  assert.deepEqual(r.hallazgos, []);
});

/** Sumideros de código: el candado debe saltar al agregarlos a un .mjs limpio. */
const SUMIDEROS_JS = [
  'el.innerHTML = x;', 'el.outerHTML = x;', "el.insertAdjacentHTML('beforeend', x);", 'document.write(x);',
  'eval(x);', 'new Function(x);', 'Function(x)();', 'import(x);', 'el.style.color = x;', "el.setAttribute('style', x);",
  "el.setAttribute('onclick', x);", 'el.onclick = f;', "setTimeout('x()', 1);", "setInterval(`x()`, 1);", 'f.srcdoc = x;',
  'r.createContextualFragment(x);', 'new DOMParser();', 'document.cookie = x;', 'localStorage.setItem(k, v);',
  'sessionStorage.x;', 'new XMLHttpRequest();', 'new WebSocket(u);', 'navigator.sendBeacon(u);', 'window.open(u);',
  "const u = 'https://ajeno.example/x';", "const u = 'http://ajeno.example/x';", "const u = '//ajeno.example/x';", "const u = 'javascript:x';",
];

test('candado por mutación: cada sumidero de código agregado a un .mjs limpio es detectado', () => {
  const limpio = readFileSync(join(SITIO, 'app/hora.mjs'), 'utf8');
  assert.deepEqual(buscarSumideros('app/hora.mjs', limpio), []);
  for (const sumidero of SUMIDEROS_JS) {
    assert.notDeepEqual(buscarSumideros('app/hora.mjs', `${limpio}\n${sumidero}\n`), [], sumidero);
  }
});

test('el candado cubre cada regla de código al menos una vez (ninguna regla queda sin probar)', () => {
  const saltadas = new Set(SUMIDEROS_JS.flatMap((s) => buscarSumideros('x.mjs', s)));
  for (const regla of REGLAS_JS) assert.ok(saltadas.has(regla.nombre), regla.nombre);
});

const SUMIDEROS_HTML = [
  '<style>p{}</style>', '<p style="color:red">', '<p onclick="x()">', '<img src="a.png">', '<iframe src="a.html"></iframe>',
  '<object data="a"></object>', '<embed src="a">', '<form action="a"></form>', '<base href="/">',
  '<script src="http://ajeno.example/x.js"></script>', '<link rel="stylesheet" href="//ajeno.example/a.css">',
  '<script type="module">x()</script>', '<script src="a.js"></script>', '<link rel="icon" href="a.ico">', '<a href="javascript:x()">y</a>',
];

test('candado por mutación: cada sumidero de HTML agregado a un index limpio es detectado', () => {
  const limpio = readFileSync(join(SITIO, 'index.html'), 'utf8');
  assert.deepEqual(buscarSumideros('index.html', limpio), []);
  for (const sumidero of SUMIDEROS_HTML) {
    assert.notDeepEqual(buscarSumideros('index.html', `${limpio}${sumidero}`), [], sumidero);
  }
  const saltadas = new Set(SUMIDEROS_HTML.flatMap((s) => buscarSumideros('x.html', s)));
  for (const regla of REGLAS_HTML) assert.ok(saltadas.has(regla.nombre), regla.nombre);
});

const SUMIDEROS_CSS = [
  "@import 'otro.css';", 'a{background:url(x.png)}', 'a{width:expression(1)}', '@font-face{font-family:x}',
  'a{background:url(http://ajeno.example/x)}', 'a{behavior:url(x)}', 'a{content:"javascript:x"}',
];

test('candado por mutación: cada sumidero de CSS agregado a la hoja es detectado', () => {
  const limpio = readFileSync(join(SITIO, 'estilos/pagina.css'), 'utf8');
  assert.deepEqual(buscarSumideros('estilos/pagina.css', limpio), []);
  for (const sumidero of SUMIDEROS_CSS) {
    assert.notDeepEqual(buscarSumideros('estilos/pagina.css', `${limpio}\n${sumidero}`), [], sumidero);
  }
  const saltadas = new Set(SUMIDEROS_CSS.flatMap((s) => buscarSumideros('x.css', s)));
  for (const regla of REGLAS_CSS) assert.ok(saltadas.has(regla.nombre), regla.nombre);
});

test('el espacio de nombres SVG es la única URL admitida', () => {
  assert.deepEqual(buscarSumideros('a.mjs', "createElementNS('http://www.w3.org/2000/svg', 'svg');"), []);
  assert.notDeepEqual(buscarSumideros('a.mjs', "createElementNS('http://www.w3.org/2000/svg.evil.example', 'svg');"), []);
});

test('listarArchivos recorre las subcarpetas y devuelve rutas relativas ordenadas', () => {
  const lista = listarArchivos(SITIO);
  assert.deepEqual(lista, [...lista].sort());
  assert.ok(lista.includes('app/hora.mjs'));
  assert.ok(lista.every((a) => !a.startsWith('/')));
});

test('extensiones sin regla (como _headers) no se escanean como código', () => {
  assert.deepEqual(buscarSumideros('_headers', "default-src 'self'; innerHTML http://x"), []);
});

test('candado: un tipo import() dentro de un comentario JSDoc no salta, pero import() en código sí', () => {
  assert.deepEqual(buscarSumideros('x.mjs', "/**\n * @returns {import('./esquema.mjs').Foto}\n */\nexport const a = 1;\n"), []);
  assert.deepEqual(buscarSumideros('x.mjs', "/**\n * @returns {import('./esquema.mjs').Foto}\n */\nconst m = import(x);\n"), ['import()']);
  assert.deepEqual(buscarSumideros('x.mjs', "const m = import('./a.mjs'); // * import(x)\n"), ['import()']);
});

test('candado: import() tras el cierre de un comentario, o en una línea que solo empieza con «*», salta', () => {
  assert.deepEqual(buscarSumideros('x.mjs', "/**\n * nota\n */ const m = await import('./otro.mjs');"), ['import()']);
  assert.deepEqual(buscarSumideros('x.mjs', "a\n  * import('./x.mjs')"), ['import()']);
});

test('candado: solo se ignoran comentarios bien formados; el tipo JSDoc real y los comentarios de línea no saltan', () => {
  assert.deepEqual(buscarSumideros('x.mjs', "/**\n * @returns {import('./esquema.mjs').Foto}\n */\nexport const a = 1;\n"), []);
  assert.deepEqual(buscarSumideros('x.mjs', "/* import(x) */ const a = 1;\n"), []);
  assert.deepEqual(buscarSumideros('x.mjs', "const a = 1; // import(x)\n// import(y)\n"), []);
  assert.deepEqual(buscarSumideros('x.mjs', "const u = 'https://ajeno.example/'; const m = import(x);\n").sort(), ['http(s)://', 'import()']);
});
