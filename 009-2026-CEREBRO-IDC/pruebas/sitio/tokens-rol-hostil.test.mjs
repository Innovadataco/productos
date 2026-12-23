// @ts-check
/**
 * Lectura hostil de `tokens`: un `hoy.fecha` imposible o un `hoy` que no está en `por_rol.dias` deja SOLO el panel por rol en «sin dato»
 * (`porRol` null); el resto de tokens se lee igual. Antes lanzaban RangeError o TypeError en el modelo y tumbaban todo el panel.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leerTokens } from '../../sitio/app/tokens-lectura.mjs';
import { modeloRol, RANGOS } from '../../sitio/app/tokens-rol-modelo.mjs';

const MONITOR = JSON.parse(readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8'));
/** @param {(t: any) => void} mutar */
const leer = (mutar) => { const t = structuredClone(MONITOR.tokens); mutar(t); return /** @type {any} */ (leerTokens(t)); };

test('el fixture se lee completo: hoy está en dias y su fecha es real', () => {
  const t = leer(() => {});
  assert.notEqual(t.porRol, null);
  assert.equal(t.hoy.fecha, t.porRol.dias.at(-1).fecha);
});

for (const fecha of ['2026-13-45', '2026-02-30', '2026-00-10', '9999-99-99']) {
  test(`hoy.fecha imposible «${fecha}»: solo por_rol queda en «sin dato»; el resto de tokens se lee`, () => {
    const t = leer((x) => { x.hoy.fecha = fecha; });
    assert.notEqual(t, null);
    assert.equal(t.porRol, null);
    assert.equal(typeof t.ahoraPorMinuto, 'number');
    assert.equal(t.hoy.fecha, fecha);
  });
}

test('hoy fuera de por_rol.dias (dias terminan antes o después de hoy): solo por_rol queda en «sin dato»', () => {
  const antes = leer((x) => { x.hoy.fecha = '2026-12-18'; });
  assert.equal(antes.porRol, null);
  const despues = leer((x) => { x.hoy.fecha = '2026-01-05'; });
  assert.equal(despues.porRol, null);
  assert.equal(antes.sinLeer, MONITOR.tokens.sin_leer);
});

test('con una lectura aceptada, el modelo corre los cinco rangos sin lanzar', () => {
  const t = leer(() => {});
  for (const r of RANGOS) assert.doesNotThrow(() => modeloRol(t.porRol, { hoy: t.hoy.fecha, hora: 10, rango: r.id, modo: 'todo' }));
});

for (const fecha of ['2026-13-45', '2026-02-30', '2026-04-31']) {
  test(`hoy y el último día de dias coinciden en una fecha imposible «${fecha}»: por_rol queda en «sin dato» (esFechaReal lo exige, no solo «hoy en dias»)`, () => {
    const t = leer((x) => { x.hoy.fecha = fecha; x.por_rol.dias.at(-1).fecha = fecha; });
    assert.notEqual(t, null);
    assert.equal(t.porRol, null);
  });
}
