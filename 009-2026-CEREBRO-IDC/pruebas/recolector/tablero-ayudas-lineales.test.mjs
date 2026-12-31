// Ayudas de costo lineal del parser del TABLERO (`recolector/tablero-topes.mjs`): dan EXACTAMENTE lo que daban las expresiones regulares de la base (las comparan con ellas, aqui copiadas como
// oraculo) y no se pasan de lo que prometen. Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { limitarMarcas, quitarEnlaces, quitarPuntuacionFinal, recortarA, TOPE_MARCAS_SEGUIDAS } from '../../recolector/tablero-topes.mjs';

// ORACULOS: las expresiones de la base, tal cual
const oraculoEnlaces = (t) => t.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
const oraculoPuntuacion = (t) => t.replace(/[\s:*·(,;.\u2013\u2014-]+$/u, '');

/** Cuantas cadenas de hasta `largo` simbolos hay sobre un alfabeto de `tamano`. */
const totalDeCadenas = (tamano, largo) => (tamano ** (largo + 1) - 1) / (tamano - 1);

/** Todas las cadenas de hasta `largo` simbolos sobre `alfabeto`, en orden. */
function* cadenas(alfabeto, largo) {
  let nivel = [''];
  yield '';
  for (let n = 1; n <= largo; n += 1) {
    const siguiente = [];
    for (const c of nivel) for (const s of alfabeto) siguiente.push(c + s);
    yield* siguiente;
    nivel = siguiente;
  }
}

test('quitarEnlaces: igual que la expresion de la base en TODAS las cadenas de hasta 7 simbolos sobre «[», «]», «(», «)» y letras', () => {
  let n = 0;
  const alfabeto = ['[', ']', '(', ')', 'a', ' '];
  for (const c of cadenas(alfabeto, 7)) {
    assert.equal(quitarEnlaces(c), oraculoEnlaces(c), JSON.stringify(c));
    n += 1;
  }
  assert.equal(n, totalDeCadenas(alfabeto.length, 7), 'se compararon todas');
});

test('quitarEnlaces: casos con nombre (el enlace valido deja su etiqueta; lo que no cierra queda intacto)', () => {
  const casos = [
    ['[a](b)', 'a'], ['x [a](b) y [c](d) z', 'x a y c z'], ['[[a](b)', '[a'], ['[a](b', '[a](b'], ['[a]x[b](c)', '[a]xb'], ['[a](b) [c](d', 'a [c](d'], ['](', ']('], ['[]()', ''],
    ['[a]](b)', '[a]](b)'], ['[a](b)(c)', 'a(c)'], ['sin enlaces', 'sin enlaces'], ['', ''], ['[a]\n(b)', '[a]\n(b)'], ['[a](\n)', 'a'],
  ];
  for (const [entrada, salida] of casos) {
    assert.equal(quitarEnlaces(entrada), salida, JSON.stringify(entrada));
    assert.equal(quitarEnlaces(entrada), oraculoEnlaces(entrada), `oraculo: ${JSON.stringify(entrada)}`);
  }
});

test('quitarPuntuacionFinal: igual que la expresion de la base en todas las cadenas de hasta 5 simbolos (espacios, signos, letras, guion largo, separadores de linea, par sustituto y sustituto suelto)', () => {
  let n = 0;
  const alfabeto = [' ', ',', 'x', '·', '\u2013', '\u2028', '-', '👾', '\ud800'];
  for (const c of cadenas(alfabeto, 5)) {
    assert.equal(quitarPuntuacionFinal(c), oraculoPuntuacion(c), JSON.stringify(c));
    n += 1;
  }
  assert.equal(n, totalDeCadenas(alfabeto.length, 5), 'se compararon todas');
  for (const c of ['28-12 07:44: ', 'a,;. ', '- - - - ', 'x\ufeff', '\u2014\u2014', '(((', 'ab\t\n']) assert.equal(quitarPuntuacionFinal(c), oraculoPuntuacion(c), JSON.stringify(c));
});

test('limitarMarcas: una tirada de hasta TOPE_MARCAS_SEGUIDAS marcas queda intacta; la de mas se acorta a ese tope, avisa y no parte un par sustituto', () => {
  const avisos = [];
  const alRecortar = () => avisos.push(1);
  const ok = `e${'\u0301'.repeat(TOPE_MARCAS_SEGUIDAS)}x`;
  assert.equal(limitarMarcas(ok, alRecortar), ok);
  assert.equal(avisos.length, 0);
  const largo = `e${'\u0301'.repeat(TOPE_MARCAS_SEGUIDAS + 1)}x`;
  assert.equal(limitarMarcas(largo, alRecortar), `e${'\u0301'.repeat(TOPE_MARCAS_SEGUIDAS)}x`);
  assert.equal(avisos.length, 1);
  const astral = `a${'\u{1d165}'.repeat(TOPE_MARCAS_SEGUIDAS + 3)}b`;
  const cortada = limitarMarcas(astral);
  assert.equal([...cortada].length, TOPE_MARCAS_SEGUIDAS + 2, 'a, el tope de marcas y b');
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(cortada), 'ningun sustituto suelto');
  assert.equal(limitarMarcas('sin marcas'), 'sin marcas');
  assert.equal(limitarMarcas(''), '');
  assert.equal(limitarMarcas('x', undefined), 'x');
  // un texto normal con tildes decompuestas (una o dos marcas por letra) no cambia
  const normal = 'Pro\u0301ximo hito: Cerebro, accio\u0301n (ejemplo)';
  assert.equal(limitarMarcas(normal, alRecortar), normal);
  assert.equal(avisos.length, 1);
});

test('limitarMarcas: dos tiradas largas separadas se acortan cada una; el resultado de la normalizacion de las marcas de la base (tildes) es el mismo', () => {
  const t = `a${'\u0301'.repeat(20)}b${'\u0316'.repeat(30)}c`;
  assert.equal(limitarMarcas(t), `a${'\u0301'.repeat(TOPE_MARCAS_SEGUIDAS)}b${'\u0316'.repeat(TOPE_MARCAS_SEGUIDAS)}c`);
  // las marcas de las tildes se descartan despues de normalizar: el texto util es el mismo con y sin acortar
  const util = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  assert.equal(util(limitarMarcas(t)), util(t));
});

test('recortarA: corta a lo mas al tope, sin dejar un sustituto alto al final; no recorta lo que cabe', () => {
  assert.equal(recortarA('abcdef', 3), 'abc');
  assert.equal(recortarA('ab👾cd', 3), 'ab', 'el par sustituto no se parte');
  assert.equal(recortarA('ab👾cd', 4), 'ab👾');
  assert.equal(recortarA('', 3), '');
});

// ---- costo: cada ayuda es lineal POR SI SOLA (los topes de celda la protegen en el parser, pero esta prueba no depende de ellos) ----
const FACTOR_MAXIMO = 2.75;
const HOLGURA_MS = 40;
const BASE_CHARS = 96 * 1024 + 11;

/** El mejor de tres tiempos de `f(entrada)`, en ms. */
function milisegundos(f, entrada) {
  let mejor = Infinity;
  for (let i = 0; i < 3; i += 1) {
    const t0 = performance.now();
    f(entrada);
    mejor = Math.min(mejor, performance.now() - t0);
  }
  return mejor;
}

function crecimientoLineal(nombre, f, armar) {
  test(`costo lineal de la ayuda: ${nombre} (N y 2N)`, () => {
    const t1 = milisegundos(f, armar(BASE_CHARS));
    const t2 = milisegundos(f, armar(BASE_CHARS * 2));
    console.log(`# medicion ayuda ${nombre}: N=${BASE_CHARS} ${t1.toFixed(2)} ms · 2N ${t2.toFixed(2)} ms`);
    assert.ok(t2 <= FACTOR_MAXIMO * t1 + HOLGURA_MS, `${nombre}: ${t1.toFixed(2)} ms con N y ${t2.toFixed(2)} ms con 2N`);
  });
}

crecimientoLineal('quitarEnlaces con «[» sin cierre', quitarEnlaces, (n) => '['.repeat(n));
crecimientoLineal('quitarEnlaces con «[a](» repetido sin «)»', quitarEnlaces, (n) => '[a]('.repeat(n / 4));
crecimientoLineal('quitarEnlaces con «[a]x» repetido', quitarEnlaces, (n) => '[a]x'.repeat(n / 4));
crecimientoLineal('quitarEnlaces con enlaces validos seguidos', quitarEnlaces, (n) => '[a](b)'.repeat(n / 6));
crecimientoLineal('quitarPuntuacionFinal con una tirada de comas y una letra al final', quitarPuntuacionFinal, (n) => `${','.repeat(n)}x`);
crecimientoLineal('quitarPuntuacionFinal con guiones y espacios', quitarPuntuacionFinal, (n) => `${'- '.repeat(n / 2)}x`);
crecimientoLineal('limitarMarcas y normalizar, con marcas en orden invertido', (t) => limitarMarcas(t).normalize('NFD'), (n) => `e${'\u0301'.repeat(n / 2)}${'\u0316'.repeat(n / 2)}`);
crecimientoLineal('limitarMarcas y normalizar, con marcas alternas', (t) => limitarMarcas(t).normalize('NFD'), (n) => `e${'\u0301\u0316'.repeat(n / 2)}`);
crecimientoLineal('quitarEnlaces con muchos «[» y un solo «]» sin «(»', quitarEnlaces, (n) => `${'['.repeat(n)}a]x`);
crecimientoLineal('quitarEnlaces con muchos «[», un «]», «(» y un «)» al final', quitarEnlaces, (n) => `${'['.repeat(n)}a](${'b'.repeat(n)})`);
crecimientoLineal('quitarPuntuacionFinal con una letra y una tirada larga de comas al final', quitarPuntuacionFinal, (n) => `x${','.repeat(n)}`);
crecimientoLineal('quitarPuntuacionFinal con tiradas de comas separadas por letras', quitarPuntuacionFinal, (n) => `${',,,x'.repeat(n / 4)}`);
