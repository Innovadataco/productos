// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estadoBarra, LATIDO_VIVO_MS, SIN_DATOS_MS } from '../../sitio/app/barra.mjs';
import { armarVista } from '../../sitio/app/vista.mjs';
import { readFileSync } from 'node:fs';

const MIN = 60 * 1000;
const FOTO = JSON.parse(readFileSync(new URL('./foto-pagina.ficticio.json', import.meta.url), 'utf8'));
const AHORA = Date.UTC(2026, 11, 17, 15, 20, 30);

test('estadoBarra: abierta con latido de menos de 45 s y foto reciente es EN_VIVO', () => {
  assert.equal(estadoBarra({ abierta: true, ultimoLatidoMs: 0, edadMs: 0 }), 'EN_VIVO');
  assert.equal(estadoBarra({ abierta: true, ultimoLatidoMs: LATIDO_VIVO_MS - 1, edadMs: MIN }), 'EN_VIVO');
});

test('estadoBarra: 45 s sin latido, o conexión cerrada, es RECONECTANDO mientras la foto tenga 3 min o menos', () => {
  assert.equal(estadoBarra({ abierta: true, ultimoLatidoMs: LATIDO_VIVO_MS, edadMs: MIN }), 'RECONECTANDO');
  assert.equal(estadoBarra({ abierta: false, ultimoLatidoMs: 0, edadMs: MIN }), 'RECONECTANDO');
  assert.equal(estadoBarra({ abierta: false, ultimoLatidoMs: Infinity, edadMs: SIN_DATOS_MS }), 'RECONECTANDO');
});

test('estadoBarra: foto de más de 3 min es SIN_DATOS, esté o no abierta la conexión', () => {
  assert.equal(SIN_DATOS_MS, 3 * MIN);
  assert.equal(estadoBarra({ abierta: true, ultimoLatidoMs: 0, edadMs: SIN_DATOS_MS + 1 }), 'SIN_DATOS');
  assert.equal(estadoBarra({ abierta: false, ultimoLatidoMs: 0, edadMs: 10 * MIN }), 'SIN_DATOS');
});

test('estadoBarra: una edad que no es número (NaN) es SIN_DATOS, no EN_VIVO', () => {
  assert.equal(estadoBarra({ abierta: true, ultimoLatidoMs: 0, edadMs: NaN }), 'SIN_DATOS');
  assert.equal(estadoBarra({ abierta: true, ultimoLatidoMs: NaN, edadMs: 0 }), 'RECONECTANDO');
});

test('la vista con tiempo real usa los textos de FORMA v0.7: EN VIVO cian, RECONECTANDO ámbar, SIN DATOS DESDE rojo', () => {
  assert.deepEqual(armarVista(FOTO, AHORA, { abierta: true, latidoMs: 1000 }).barra, { texto: 'EN VIVO · foto 10:20', color: 'c-cian' });
  assert.deepEqual(armarVista(FOTO, AHORA, { abierta: false, latidoMs: 1000 }).barra, { texto: 'RECONECTANDO · foto 10:20', color: 'c-ambar' });
  const vieja = armarVista(FOTO, AHORA + 4 * MIN, { abierta: true, latidoMs: 1000 });
  assert.deepEqual(vieja.barra, { texto: 'SIN DATOS DESDE 10:20', color: 'c-rojo' });
  assert.equal(vieja.vieja, true);
  assert.equal(vieja.cabecera.estado.texto, 'SIN DATOS');
});

test('la vista con tiempo real: con RECONECTANDO los datos no se atenúan (vieja es false)', () => {
  assert.equal(armarVista(FOTO, AHORA + 2 * MIN, { abierta: false, latidoMs: Infinity }).vieja, false);
});

test('la vista sin tiempo real conserva la regla de siempre: 15 min', () => {
  assert.equal(armarVista(FOTO, AHORA + 10 * MIN).vieja, false);
  assert.equal(armarVista(FOTO, AHORA + 16 * MIN).vieja, true);
});
