// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { TABLEROS, tableroPorId, tableroPorTecla } from '../../sitio/app/tableros.mjs';

const SITIO = fileURLToPath(new URL('../../sitio/', import.meta.url));

test('TABLEROS: los tres tableros del contrato, en orden, con sus textos fijos', () => {
  assert.deepEqual(TABLEROS, [
    { id: 'inicio', href: './', tecla: '0', texto: 'Inicio' },
    { id: 'operacion', href: 'index.html', tecla: '1', texto: 'Control de operación' },
    { id: 'mapa', href: 'monitor.html', tecla: '2', texto: 'Mapa vivo' },
  ]);
});

test('TABLEROS: la lista y cada tablero están congelados', () => {
  assert.equal(Object.isFrozen(TABLEROS), true);
  for (const t of TABLEROS) assert.equal(Object.isFrozen(t), true, t.id);
  assert.throws(() => { /** @type {any} */ (TABLEROS).push({}); }, TypeError);
  assert.throws(() => { /** @type {any} */ (TABLEROS[0]).tecla = '9'; }, TypeError);
});

test('TABLEROS: ids y teclas únicos, y cada href existe en sitio/ (salvo «./»)', () => {
  assert.equal(new Set(TABLEROS.map((t) => t.id)).size, TABLEROS.length);
  assert.equal(new Set(TABLEROS.map((t) => t.tecla)).size, TABLEROS.length);
  const archivos = TABLEROS.filter((t) => t.href !== './');
  assert.ok(archivos.length > 0);
  for (const t of archivos) assert.equal(existsSync(join(SITIO, t.href)), true, t.href);
});

test('tableroPorId: devuelve el tablero (el mismo objeto) por cada id conocido', () => {
  for (const t of TABLEROS) assert.equal(tableroPorId(t.id), t);
});

test('tableroPorTecla: devuelve el tablero (el mismo objeto) por cada tecla conocida', () => {
  for (const t of TABLEROS) assert.equal(tableroPorTecla(t.tecla), t);
});

test('tableroPorId y tableroPorTecla: null si no hay, sin colar Object.prototype', () => {
  const raros = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'prototype', '', ' ', '3', 'Inicio', 'INICIO', '01', 0, 1, null, undefined, {}, [], ['inicio'], true];
  for (const v of raros) {
    assert.equal(tableroPorId(/** @type {any} */ (v)), null, `id ${String(v)}`);
    assert.equal(tableroPorTecla(/** @type {any} */ (v)), null, `tecla ${String(v)}`);
  }
});

test('tableroPorId y tableroPorTecla: sin argumento devuelven null', () => {
  assert.equal(/** @type {any} */ (tableroPorId)(), null);
  assert.equal(/** @type {any} */ (tableroPorTecla)(), null);
});
