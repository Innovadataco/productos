// @ts-check
/** Formato es-CO de las cifras de tokens: una sola función pura, sin depender del ICU del navegador ni de Node. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatoTokens, nombreMes, SIN_DATO } from '../../sitio/app/tokens-formato.mjs';

const MIL = 10 ** 3;
const MILLON = 10 ** 6;

test('formatoTokens «entero»: punto de miles y sin decimales, también en 4 cifras', () => {
  const casos = [[0, '0'], [7, '7'], [999, '999'], [MIL, '1.000'], [413 * MIL + 265, '413.265'], [5 * MILLON + 41 * MIL, '5.041.000']];
  for (const [n, esperado] of casos) assert.equal(formatoTokens(/** @type {number} */ (n), 'entero'), esperado, String(n));
});

test('formatoTokens «millones»: una decimal con coma bajo 1.000 M y entero con punto de miles desde ahí (como el boceto)', () => {
  const casos = [
    [656 * MILLON + 900 * MIL, '656,9 M'], [(2 * 1000 + 439) * MILLON, '2.439 M'], [5 * MILLON + 41 * MIL, '5,0 M'],
    [MILLON, '1,0 M'], [63 * MILLON + 471 * MIL, '63,5 M'], [999 * MILLON + 960 * MIL, '1.000 M'], [(1 * 1000 + 234) * MILLON + 600 * MIL, '1.235 M'],
  ];
  for (const [n, esperado] of casos) assert.equal(formatoTokens(/** @type {number} */ (n), 'millones'), esperado, String(n));
});

test('formatoTokens «millones»: lo que no llega a un millón se escribe con hasta 3 decimales y nunca como 0 si hay consumo', () => {
  const casos = [[0, '0 M'], [8 * MIL, '0,008 M'], [31 * MIL, '0,031 M'], [119 * MIL, '0,119 M'], [500, '0,001 M'], [499, '<0,001 M'], [1, '<0,001 M']];
  for (const [n, esperado] of casos) assert.equal(formatoTokens(/** @type {number} */ (n), 'millones'), esperado, String(n));
});

test('formatoTokens: lo que no es un entero no negativo seguro es «sin dato», nunca 0 ni NaN', () => {
  for (const malo of [null, undefined, '5', -1, 1.5, NaN, Infinity, 2 ** 60, {}, []]) {
    assert.equal(formatoTokens(/** @type {any} */ (malo), 'entero'), SIN_DATO, String(malo));
    assert.equal(formatoTokens(/** @type {any} */ (malo), 'millones'), SIN_DATO, String(malo));
  }
  assert.equal(SIN_DATO, 'sin dato');
});

test('formatoTokens: un modo desconocido lanza (no se adivina)', () => {
  assert.throws(() => formatoTokens(5, /** @type {any} */ ('otro')), /modo/);
});

test('nombreMes: el mes de AAAA-MM en español y con mayúscula inicial; lo que no vale es vacío', () => {
  assert.equal(nombreMes('2026-12'), 'Diciembre');
  assert.equal(nombreMes('2027-01'), 'Enero');
  for (const malo of ['2026-13', '2026-00', '2026', '', null, 5, 'diciembre']) assert.equal(nombreMes(/** @type {any} */ (malo)), '', String(malo));
});
