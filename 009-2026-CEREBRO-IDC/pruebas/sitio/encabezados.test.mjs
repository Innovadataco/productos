// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leerEncabezados } from './servidor.mjs';

const RUTA_HEADERS = new URL('../../sitio/_headers', import.meta.url);

const DIAS_ANIO = 365;
const SEGUNDOS_DIA = 24 * 60 * 60;

/** ESPECIFICACION v0.6 §6, texto literal. */
const ESPERADO = Object.freeze({
  'Content-Security-Policy': "default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex',
  'Strict-Transport-Security': `max-age=${DIAS_ANIO * SEGUNDOS_DIA}; includeSubDomains`,
});

test('_headers tiene exactamente una regla /* con los 5 de ESPECIFICACION §6 v0.6 más HSTS (B-6)', () => {
  const texto = readFileSync(RUTA_HEADERS, 'utf8');
  const lineas = [
    '/*',
    ...Object.entries(ESPERADO).map(([nombre, valor]) => `  ${nombre}: ${valor}`),
  ];
  assert.equal(texto, `${lineas.join('\n')}\n`);
});

test('_headers leído con el analizador da los 6 encabezados exactos, ninguno repetido ni de más', () => {
  const leidos = leerEncabezados(readFileSync(RUTA_HEADERS, 'utf8'));
  assert.deepEqual(Object.fromEntries(leidos), ESPERADO);
  assert.equal(leidos.size, 6);
});

test('_headers no trae unsafe-inline, unsafe-eval, comodines ni orígenes externos', () => {
  const csp = readFileSync(RUTA_HEADERS, 'utf8');
  for (const prohibido of ['unsafe-inline', 'unsafe-eval', 'http:', 'https:', '*.', 'data:', 'blob:', 'Access-Control']) {
    assert.equal(csp.includes(prohibido), false, prohibido);
  }
});

test('analizador: acepta una regla /* y devuelve un Map inmutable', () => {
  const m = leerEncabezados('/*\n  A: uno\n  B: dos: con dos puntos\n');
  assert.deepEqual([...m], [['A', 'uno'], ['B', 'dos: con dos puntos']]);
  assert.throws(() => m.set('C', 'x'));
  assert.ok(Object.isFrozen(m));
});

test('analizador: rechaza texto vacío, otra ruta, encabezado sin regla y encabezado repetido', () => {
  for (const malo of ['', '\n', '/app/*\n  A: 1\n', '  A: 1\n', '/*\n  A: 1\n  A: 2\n', '/*\n  A: 1\n/otra\n  B: 2\n', '/*\n  sin dos puntos\n']) {
    assert.throws(() => leerEncabezados(malo), JSON.stringify(malo));
  }
});
