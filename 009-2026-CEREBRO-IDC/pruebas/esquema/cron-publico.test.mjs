// @ts-check
/**
 * `programadas[].cron` publico: cinco campos cron con RANGO por campo (minuto 0-59, hora 0-23, dia 1-31, mes 1-12,
 * dia de la semana 0-7), uno o varios unidos con « · », o «cada N s|min|h». Un cron fuera de rango no es un canal de
 * digitos: sale null (security delta, B-3). Datos inventados.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { esCronPublico } from '../../sitio/esquema/herramientas.mjs';

const VALIDOS = ['0 7 * * 1-5', '*/5 * * * *', '0 0,12 * * 0', '30 6 1 1 *', '0-59/15 * * * 7', '0 7 * * 1-5 · 0 19 * * 1-5', 'cada 30 min', 'cada 2 h', 'cada 45 s'];
const FUERA_DE_RANGO = ['99 99 99 99 99', '60 * * * *', '* 24 * * *', '* * 0 * *', '* * 32 * *', '* * * 0 *', '* * * 13 *', '* * * * 8', '0-60 * * * *', '5-1 * * * *', '*/0 * * * *', '*/60 * * * *'];
const MAL_FORMADOS = ['', '0 7 * *', '0 7 * * * *', '0,, * * * *', '1- * * * *', '-1 * * * *', '*/ * * * *', '1/2/3 * * * *', '0 7 * * 1-5 ·', '0 7 * * 1 ·  0 7 * * 2', 'cada min', 'cada 0 min', 'x 7 * * *', '0 7 * * 1\n0 7 * * 2', '00000000000000000000000000000 * * * *'];

test('esCronPublico: acepta los cron de cinco campos dentro de rango y «cada N …»', () => {
  for (const v of VALIDOS) assert.equal(esCronPublico(v), true, v);
});

test('esCronPublico: rechaza un campo fuera de su rango (no es un canal de digitos)', () => {
  for (const v of FUERA_DE_RANGO) assert.equal(esCronPublico(v), false, v);
});

test('esCronPublico: rechaza lo mal formado, lo que no es texto y los saltos de linea', () => {
  for (const v of MAL_FORMADOS) assert.equal(esCronPublico(v), false, JSON.stringify(v));
  for (const v of [null, undefined, 7, {}, []]) assert.equal(esCronPublico(v), false);
});
