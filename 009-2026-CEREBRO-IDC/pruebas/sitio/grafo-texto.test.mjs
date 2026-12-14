// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recortar, partir, duracion, conEdadAlInicio } from '../../sitio/app/grafo-texto.mjs';

/** Medida falsa: 5 unidades por carácter (el «…» también cuenta 5). */
const ancho = (/** @type {string} */ t) => [...t].length * 5;

test('recortar: lo que cabe queda igual; lo que no, termina en «…» y cabe', () => {
  assert.equal(recortar('hola', 100, ancho), 'hola');
  assert.equal(recortar('hola', 20, ancho), 'hola');
  const r = recortar('una acción muy larga de ejemplo', 60, ancho);
  assert.ok(r.endsWith('…'));
  assert.ok(ancho(r) <= 60, r);
  assert.equal(r, 'una acción…');
});

test('recortar: sin espacio ni para «…» da «…» o vacío; nunca deja un espacio antes de «…»', () => {
  assert.equal(recortar('hola mundo', 5, ancho), '…');
  assert.equal(recortar('hola mundo', 1, ancho), '…');
  assert.equal(recortar('hola mundo', 30, ancho), 'hola…');
  assert.equal(recortar('', 10, ancho), '');
});

test('recortar: no parte un carácter de dos unidades (emoji) a la mitad', () => {
  const r = recortar('ab😀cd😀ef', 25, ancho);
  assert.ok(!/[\ud800-\udbff]…?$/.test(r), r);
});

test('partir: llena la primera línea por palabras y recorta la última con «…»', () => {
  assert.deepEqual(partir('sin corrida reciente', 60, ancho, 2), ['sin corrida', 'reciente']);
  assert.deepEqual(partir('uno', 60, ancho, 2), ['uno']);
  const l = partir('una frase demasiado larga para dos líneas pequeñas', 60, ancho, 2);
  assert.equal(l.length, 2);
  assert.ok(l[1].endsWith('…'));
  assert.ok(l.every((x) => ancho(x) <= 60));
  assert.deepEqual(partir('', 60, ancho, 2), ['']);
});

test('partir: una palabra más larga que la línea se recorta', () => {
  const l = partir('supercalifragilisticoespialidoso fin', 40, ancho, 2);
  assert.ok(l[0].endsWith('…'));
  assert.ok(ancho(l[0]) <= 40);
});

test('duracion: segundos, minutos, horas y días con horas', () => {
  const SEG = 1000;
  const MIN = 60 * SEG;
  const HORA = 60 * MIN;
  const DIA = 24 * HORA;
  assert.equal(duracion(0), '0 s');
  assert.equal(duracion(-5 * SEG), '0 s');
  assert.equal(duracion(40 * SEG), '40 s');
  assert.equal(duracion(MIN - 1), '59 s');
  assert.equal(duracion(MIN), '1 min');
  assert.equal(duracion(12 * MIN + 59 * SEG), '12 min');
  assert.equal(duracion(HORA), '1 h');
  assert.equal(duracion(3 * HORA + 22 * MIN), '3 h');
  assert.equal(duracion(DIA), '1 d');
  assert.equal(duracion(2 * DIA + 4 * HORA + 2 * MIN), '2 d 4 h');
  assert.equal(duracion(Number.NaN), '0 s');
});

test('conEdadAlInicio: «x · desde hace 3 min» pasa a «3m · x»; sin antigüedad, el mismo texto', () => {
  assert.equal(conEdadAlInicio('Bash · corre las pruebas · desde hace 3 min'), '3m · Bash · corre las pruebas');
  assert.equal(conEdadAlInicio('algo · desde hace 40 s'), '40s · algo');
  assert.equal(conEdadAlInicio('algo · desde hace 2 h'), '2h · algo');
  assert.equal(conEdadAlInicio('algo · desde hace 2 d 4 h'), '2d · algo');
  assert.equal(conEdadAlInicio('sin acción registrada'), 'sin acción registrada');
  assert.equal(conEdadAlInicio('última corrida 07:00'), 'última corrida 07:00');
});
