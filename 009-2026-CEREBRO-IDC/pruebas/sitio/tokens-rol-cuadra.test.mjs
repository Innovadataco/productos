// @ts-check
/**
 * «Ahora» por rol tiene que cuadrar con «Ahora» global: la suma de `por_rol.ahora` difiere de `ahora_por_minuto` como máximo en el número de
 * roles (la holgura del redondeo, la misma del validador). Si no cuadra, SOLO la lista por rol pasa a «sin dato» (`porRol` null); el resto
 * de tokens, «Ahora» global incluido, sigue, y el Inicio y Control de operación muestran la misma cifra. Datos inventados.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leerTokens } from '../../sitio/app/tokens-lectura.mjs';
import { iniciarHome } from '../../sitio/app/home-app.mjs';
import { iniciarTokens } from '../../sitio/app/tokens-app.mjs';
import { crearDocHome } from './home-doc.mjs';
import { crearDocFalso } from './doc-falso.mjs';

const MONITOR = JSON.parse(readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8'));
const SUMA = Object.values(/** @type {Record<string, number>} */ (MONITOR.tokens.por_rol.ahora)).reduce((s, v) => s + v, 0);
const ROLES = Object.keys(MONITOR.tokens.por_rol.ahora).length;
const AHORA = Date.parse('2026-12-17T10:22:00-05:00');

/** @param {number} global el `ahora_por_minuto` @returns {any} */
const leerCon = (global) => { const t = structuredClone(MONITOR.tokens); t.ahora_por_minuto = global; return leerTokens(t); };
/** @param {number} global @returns {string} */
const cuerpoCon = (global) => { const o = structuredClone(MONITOR); o.tokens.ahora_por_minuto = global; return JSON.stringify(o); };
const temporizador = () => (/** @type {() => void} */ _fn, /** @type {number} */ _ms) => () => {};
/** @param {string} cuerpo */
const respuesta = (cuerpo) => async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => cuerpo });

test('el fixture cuadra exacto: la lista por rol se lee', () => {
  assert.equal(SUMA, MONITOR.tokens.ahora_por_minuto);
  assert.notEqual(leerCon(SUMA).porRol, null);
});

test('borde de la holgura: diferencia == número de roles cuadra; == roles + 1 no cuadra (en los dos sentidos)', () => {
  assert.ok(ROLES > 0);
  assert.notEqual(leerCon(SUMA + ROLES).porRol, null, 'justo en el borde (más)');
  assert.notEqual(leerCon(SUMA - ROLES).porRol, null, 'justo en el borde (menos)');
  assert.equal(leerCon(SUMA + ROLES + 1).porRol, null, 'un token pasado (más)');
  assert.equal(leerCon(SUMA - ROLES - 1).porRol, null, 'un token pasado (menos)');
});

test('si no cuadra: solo por_rol queda en «sin dato»; «Ahora» global y el resto de tokens se leen igual', () => {
  const t = leerCon(SUMA + 5 * 10 ** 5 + 3);
  assert.equal(t.porRol, null);
  assert.equal(t.ahoraPorMinuto, SUMA + 5 * 10 ** 5 + 3);
  assert.equal(t.hoy.fecha, MONITOR.tokens.hoy.fecha);
  assert.equal(t.mes.mes, MONITOR.tokens.mes.mes);
});

test('en pantalla: con un monitor que no cuadra la lista por rol dice «sin dato», «Ahora» global se ve y el Inicio muestra la misma cifra', async () => {
  const global = SUMA + 7 * 10 ** 5 + 1;
  const cuerpo = cuerpoCon(global);
  const inicio = crearDocHome();
  const home = iniciarHome({ doc: inicio.doc, pedir: respuesta(cuerpo), ahora: () => AHORA, unaVez: temporizador(), cadaIntervalo: temporizador(), leerUltimo: () => null });
  const control = crearDocFalso();
  const tokens = iniciarTokens({ doc: control.doc, pedir: respuesta(cuerpo), unaVez: temporizador() });
  await home.ciclo.espera();
  await tokens.ciclo.espera();
  const el = (/** @type {string} */ id) => control.elementos.get(id);
  assert.equal(el('rr-sindato')?.textContent, 'Por rol: sin dato');
  assert.equal(el('rr-ahora')?.children.length, 0, 'sin lista por rol');
  const esperado = new Intl.NumberFormat('es-CO').format(global);
  assert.equal(el('tk-ahora')?.textContent, esperado, '«Ahora» global sigue');
  assert.equal(inicio.el('home-tk-ahora').textContent, el('tk-ahora')?.textContent, 'Inicio y Control: la misma cifra');
});

test('en pantalla, un monitor que cuadra: Inicio y Control muestran la misma cifra y la lista por rol sale', async () => {
  const cuerpo = JSON.stringify(MONITOR);
  const inicio = crearDocHome();
  const home = iniciarHome({ doc: inicio.doc, pedir: respuesta(cuerpo), ahora: () => AHORA, unaVez: temporizador(), cadaIntervalo: temporizador(), leerUltimo: () => null });
  const control = crearDocFalso();
  const tokens = iniciarTokens({ doc: control.doc, pedir: respuesta(cuerpo), unaVez: temporizador() });
  await home.ciclo.espera();
  await tokens.ciclo.espera();
  assert.equal(inicio.el('home-tk-ahora').textContent, control.elementos.get('tk-ahora')?.textContent);
  assert.equal(control.elementos.get('rr-ahora')?.children.length, 2);
});
