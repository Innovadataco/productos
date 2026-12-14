// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { horaBogota, leerGenerada, edadMs, esVieja, esAdelantada, MS_MINUTO, EDAD_MAXIMA_MS, ADELANTO_MAXIMO_MS } from '../../sitio/app/hora.mjs';

const MIN = MS_MINUTO;

test('horaBogota: 15:22Z es 10:22:00 en Bogotá', () => {
  assert.equal(horaBogota(Date.UTC(2026, 11, 17, 15, 22, 0)), '10:22:00');
});

test('horaBogota: la medianoche es 00:00:00 y nunca 24:00:00', () => {
  assert.equal(horaBogota(Date.UTC(2026, 11, 17, 5, 0, 0)), '00:00:00');
  assert.equal(horaBogota(Date.UTC(2026, 11, 17, 4, 59, 59)), '23:59:59');
});

test('horaBogota: rellena con ceros', () => {
  assert.equal(horaBogota(Date.UTC(2026, 11, 17, 14, 5, 9)), '09:05:09');
});

test('leerGenerada: 2026-12-17T10:20-05:00 da 10:20, 17-12 y su época UTC', () => {
  const r = leerGenerada('2026-12-17T10:20-05:00');
  assert.deepEqual(r, { ok: true, hora: '10:20', dia: '17-12', epocaMs: Date.UTC(2026, 11, 17, 15, 20) });
});

test('leerGenerada: el resultado está congelado', () => {
  assert.ok(Object.isFrozen(leerGenerada('2026-12-17T10:20-05:00')));
  assert.ok(Object.isFrozen(leerGenerada('basura')));
});

test('leerGenerada: cruza la medianoche UTC (23:50 -05 es el día siguiente en UTC)', () => {
  const r = leerGenerada('2026-12-31T23:50-05:00');
  assert.deepEqual(r, { ok: true, hora: '23:50', dia: '31-12', epocaMs: Date.UTC(2027, 0, 1, 4, 50) });
});

test('leerGenerada: rechaza mes 13, mes 00, día 32, día 00, hora 24, minuto 60', () => {
  for (const malo of [
    '2026-13-17T10:20-05:00', '2026-00-17T10:20-05:00', '2026-12-32T10:20-05:00',
    '2026-12-00T10:20-05:00', '2026-12-17T24:20-05:00', '2026-12-17T10:60-05:00',
  ]) assert.deepEqual(leerGenerada(malo), { ok: false }, malo);
});

test('leerGenerada: rechaza días que no existen (31 de abril, 29-02 sin bisiesto)', () => {
  assert.deepEqual(leerGenerada('2026-04-31T10:20-05:00'), { ok: false });
  assert.deepEqual(leerGenerada('2026-02-29T10:20-05:00'), { ok: false });
  assert.equal(leerGenerada('2028-02-29T10:20-05:00').ok, true);
});

test('leerGenerada: rechaza sin -05:00, con otra zona o con relleno', () => {
  for (const malo of [
    '2026-12-17T10:20', '2026-12-17T10:20Z', '2026-12-17T10:20-04:00', '2026-12-17T10:20+05:00',
    ' 2026-12-17T10:20-05:00', '2026-12-17T10:20-05:00\n', '2026-12-17T10:20:00-05:00',
    '2026-12-17 10:20-05:00', '２０２６-12-17T10:20-05:00',
  ]) assert.deepEqual(leerGenerada(malo), { ok: false }, JSON.stringify(malo));
});

test('leerGenerada: rechaza lo que no es texto', () => {
  for (const malo of [undefined, null, 0, {}, [], true, () => 1])
    assert.deepEqual(leerGenerada(/** @type {any} */ (malo)), { ok: false });
});

test('edadMs: diferencia en ms entre ahora y la foto', () => {
  assert.equal(edadMs(1000, 1000 + 5 * MIN), 5 * MIN);
});

test('esVieja: 15 min exactos sigue viva y 15 min + 1 ms es vieja', () => {
  const foto = Date.UTC(2026, 11, 17, 15, 20);
  assert.equal(esVieja(foto, foto + 15 * MIN), false);
  assert.equal(esVieja(foto, foto + 15 * MIN + 1), true);
});

test('esVieja: una foto recién generada o del futuro cercano está viva', () => {
  const foto = Date.UTC(2026, 11, 17, 15, 20);
  assert.equal(esVieja(foto, foto), false);
  assert.equal(esVieja(foto, foto - MIN), false);
});

test('leerGenerada: rechaza años anteriores a 1970 (Date.UTC los mapea a 19xx)', () => {
  assert.deepEqual(leerGenerada('0050-12-17T10:20-05:00'), { ok: false });
});

test('MS_MINUTO es un minuto real y los topes se derivan de él (15 min de vejez, 5 min de adelanto)', () => {
  assert.equal(MS_MINUTO, Date.UTC(2026, 11, 17, 15, 1) - Date.UTC(2026, 11, 17, 15, 0));
  assert.equal(EDAD_MAXIMA_MS, 15 * MS_MINUTO);
  assert.equal(ADELANTO_MAXIMO_MS, 5 * MS_MINUTO);
});

test('esAdelantada: exactamente 5 min por delante del reloj no falla; 1 ms más, sí', () => {
  const ahora = Date.UTC(2026, 11, 17, 15, 22);
  assert.equal(esAdelantada(ahora + 5 * MIN, ahora), false);
  assert.equal(esAdelantada(ahora + 5 * MIN + 1, ahora), true);
});

test('esAdelantada: una foto igual, anterior o apenas adelantada no es adelantada; una muy adelantada, sí', () => {
  const ahora = Date.UTC(2026, 11, 17, 15, 22);
  for (const foto of [ahora, ahora - MIN, ahora - 36 * MIN, ahora + MIN, ahora + 4 * MIN]) assert.equal(esAdelantada(foto, ahora), false);
  for (const foto of [ahora + 6 * MIN, ahora + 60 * MIN]) assert.equal(esAdelantada(foto, ahora), true);
});

test('horaBogota: aritmética fija de -5 h; la medianoche UTC es 19:00 del día anterior y el cambio de año no rompe', () => {
  assert.equal(horaBogota(Date.UTC(2027, 0, 1, 0, 0, 0)), '19:00:00');
  assert.equal(horaBogota(Date.UTC(2027, 0, 1, 5, 0, 0)), '00:00:00');
  assert.equal(horaBogota(Date.UTC(2024, 1, 29, 23, 59, 59)), '18:59:59');
});

test('horaBogota: instantes anteriores a 1970 también salen bien', () => {
  assert.equal(horaBogota(-1), '18:59:59');
  assert.equal(horaBogota(5 * 3600000), '00:00:00');
});

test('horaBogota: un valor que no es un número finito da texto vacío y nunca «NaN»', () => {
  for (const malo of [NaN, Infinity, -Infinity, /** @type {any} */ (undefined), /** @type {any} */ (null), /** @type {any} */ ('x')]) {
    assert.equal(horaBogota(malo), '');
  }
});

test('hora.mjs no usa Intl: no construye formateadores al cargar el módulo', () => {
  assert.equal(/Intl|toLocale/.test(readFileSync(new URL('../../sitio/app/hora.mjs', import.meta.url), 'utf8')), false);
});
