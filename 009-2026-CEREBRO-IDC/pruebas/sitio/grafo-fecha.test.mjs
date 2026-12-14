// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tsDeFecha } from '../../sitio/app/grafo-fecha.mjs';

/** Instante en Bogotá (UTC-5). */
const bogota = (a, m, d, h = 0, min = 0) => Date.UTC(a, m - 1, d, h + 5, min);
const GEN = bogota(2026, 12, 17, 10, 20);

test('fecha con hora: el año sale de «generada»', () => {
  assert.equal(tsDeFecha('17-12 09:58', GEN), bogota(2026, 12, 17, 9, 58));
  assert.equal(tsDeFecha('15-12 06:20', GEN), bogota(2026, 12, 15, 6, 20));
});

test('fecha sin hora: medianoche de ese día', () => {
  assert.equal(tsDeFecha('16-12', GEN), bogota(2026, 12, 16));
  assert.equal(tsDeFecha('17-12', GEN), bogota(2026, 12, 17));
});

test('si con el año de la foto queda en el futuro, se usa el año anterior', () => {
  assert.equal(tsDeFecha('18-12', GEN), bogota(2025, 12, 18));
  assert.equal(tsDeFecha('17-12 10:21', GEN), bogota(2025, 12, 17, 10, 21));
  assert.equal(tsDeFecha('17-12 10:20', GEN), GEN);
});

test('cruce de año: 31-12 leído el 01-01 es del año anterior; 01-01 leído el 01-01 es de este año', () => {
  const genEnero = bogota(2027, 1, 1, 0, 30);
  assert.equal(tsDeFecha('31-12 23:50', genEnero), bogota(2026, 12, 31, 23, 50));
  assert.equal(tsDeFecha('31-12', genEnero), bogota(2026, 12, 31));
  assert.equal(tsDeFecha('01-01', genEnero), bogota(2027, 1, 1));
  assert.equal(tsDeFecha('01-01 00:10', genEnero), bogota(2027, 1, 1, 0, 10));
  assert.equal(tsDeFecha('01-01 00:31', genEnero), bogota(2026, 1, 1, 0, 31));
});

test('el año sale de la hora de Bogotá, no de UTC (31-12 a las 23:30 en Bogotá ya es 01-01 en UTC)', () => {
  const gen = bogota(2026, 12, 31, 23, 30);
  assert.equal(tsDeFecha('31-12 23:00', gen), bogota(2026, 12, 31, 23, 0));
});

test('29-02: vale en un año bisiesto; si ni este año ni el anterior lo tienen, no hay fecha', () => {
  assert.equal(tsDeFecha('29-02', bogota(2028, 3, 1, 8, 0)), bogota(2028, 2, 29));
  assert.equal(tsDeFecha('29-02', bogota(2027, 3, 1, 8, 0)), null);
  assert.equal(tsDeFecha('29-02', bogota(2029, 2, 28, 8, 0)), bogota(2028, 2, 29));
});

test('texto que no es una fecha, o fecha que no existe: null', () => {
  for (const malo of ['', 'ayer', '17/12', '17-12 9:58', '32-12', '00-12', '17-13', '17-00', '30-02', '17-12 24:00', '17-12 10:60', ' 17-12', '17-12 10:20 ', null, undefined, 5]) {
    assert.equal(tsDeFecha(/** @type {any} */ (malo), GEN), null, String(malo));
  }
});
