// @ts-check
/**
 * Marca de «alerta nueva» en la cabecera de «Flujo · mensajes»: sale cuando el monitor trae un evento CONSUMO_ANORMAL que quien lee aún no vio
 * (el flujo estaba plegado), se apaga al abrir el flujo y no se enciende con el flujo abierto. El conteo del plegable no cambia.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iniciarTokens } from '../../sitio/app/tokens-app.mjs';
import { crearDocFalso } from './doc-falso.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
/** @param {number} n cuántos eventos CONSUMO_ANORMAL trae el monitor @returns {string} */
const monitorCon = (n) => {
  const o = JSON.parse(TEXTO);
  const modelo = o.eventos.find((/** @type {any} */ e) => e.tipo === 'CONSUMO_ANORMAL');
  o.eventos = o.eventos.filter((/** @type {any} */ e) => e.tipo !== 'CONSUMO_ANORMAL').concat(Array.from({ length: n }, (_, i) => ({ ...modelo, id: `a${i}` })));
  return JSON.stringify(o);
};

const INTERVALO_MS = 5000;

/** Un panel que lee lo que diga `cuerpo()` en cada ciclo; `otraLectura()` dispara el temporizador de la siguiente. @param {() => string} cuerpo */
async function montar(cuerpo) {
  const d = crearDocFalso();
  /** @type {(() => void)[]} */ const siguientes = [];
  const unaVez = (/** @type {() => void} */ fn, /** @type {number} */ ms) => { if (ms === INTERVALO_MS) siguientes.push(fn); return () => {}; };
  const t = iniciarTokens({ doc: d.doc, pedir: async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => cuerpo() }), unaVez });
  await t.ciclo.espera();
  const otraLectura = async () => { /** @type {() => void} */ (siguientes.pop())(); await t.ciclo.espera(); };
  return { ...d, t, otraLectura, marca: /** @type {any} */ (d.elementos.get('flujo-alerta')) };
}

test('con un evento CONSUMO_ANORMAL sin ver y el flujo plegado, la cabecera lo marca (visible, con texto)', async () => {
  const { marca } = await montar(() => monitorCon(1));
  assert.equal(marca.clases.has('oculto'), false);
  assert.match(marca.textContent, /alerta/);
});

test('sin eventos CONSUMO_ANORMAL la marca no sale', async () => {
  const { marca } = await montar(() => monitorCon(0));
  assert.equal(marca.clases.has('oculto'), true);
  assert.equal(marca.textContent, '');
});

test('abrir el flujo apaga la marca; una alerta posterior la vuelve a encender solo si el flujo está plegado', async () => {
  let n = 1;
  const { marca, elementos, otraLectura } = await montar(() => monitorCon(n));
  elementos.get('flujo-boton')?.setAttribute('aria-expanded', 'true');
  elementos.get('flujo-boton')?.disparar('click');
  assert.equal(marca.clases.has('oculto'), true);
  elementos.get('flujo-boton')?.setAttribute('aria-expanded', 'false');
  n = 2;
  await otraLectura();
  assert.equal(marca.clases.has('oculto'), false, 'llegó otra con el flujo plegado');
  elementos.get('flujo-boton')?.setAttribute('aria-expanded', 'true');
  elementos.get('flujo-boton')?.disparar('click');
  assert.equal(marca.clases.has('oculto'), true);
});

test('con el flujo ya abierto una alerta nueva no deja marca (se está viendo)', async () => {
  let n = 0;
  const { marca, elementos, otraLectura } = await montar(() => monitorCon(n));
  elementos.get('flujo-boton')?.setAttribute('aria-expanded', 'true');
  n = 1;
  await otraLectura();
  assert.equal(marca.clases.has('oculto'), true);
});

test('el conteo del plegable no se toca: la marca es aparte', async () => {
  const { elementos } = await montar(() => monitorCon(2));
  assert.equal(elementos.get('flujo-conteo')?.textContent, '');
});

/** @param {string[]} ids ids de los eventos CONSUMO_ANORMAL que trae el monitor @returns {string} */
const monitorConIds = (ids) => {
  const o = JSON.parse(TEXTO);
  const modelo = o.eventos.find((/** @type {any} */ e) => e.tipo === 'CONSUMO_ANORMAL');
  o.eventos = o.eventos.filter((/** @type {any} */ e) => e.tipo !== 'CONSUMO_ANORMAL').concat(ids.map((id) => ({ ...modelo, id })));
  return JSON.stringify(o);
};

test('en un mismo sondeo expira una alerta y llega otra: la marca sale (se cuentan alertas distintas, no cuántas hay)', async () => {
  let ids = ['x1'];
  const { marca, elementos, otraLectura } = await montar(() => monitorConIds(ids));
  elementos.get('flujo-boton')?.setAttribute('aria-expanded', 'true');
  elementos.get('flujo-boton')?.disparar('click');
  elementos.get('flujo-boton')?.setAttribute('aria-expanded', 'false');
  assert.equal(marca.clases.has('oculto'), true, 'la vista x1 queda vista');
  ids = ['x2'];
  await otraLectura();
  assert.equal(marca.clases.has('oculto'), false, 'x1 expiró y x2 es nueva: cuenta igual (1 y 1)');
});

test('expiran todas las alertas vistas y después llega una nueva con el flujo plegado: la marca sale', async () => {
  let ids = ['y1', 'y2'];
  const { marca, elementos, otraLectura } = await montar(() => monitorConIds(ids));
  elementos.get('flujo-boton')?.setAttribute('aria-expanded', 'true');
  elementos.get('flujo-boton')?.disparar('click');
  elementos.get('flujo-boton')?.setAttribute('aria-expanded', 'false');
  ids = [];
  await otraLectura();
  assert.equal(marca.clases.has('oculto'), true);
  ids = ['y3'];
  await otraLectura();
  assert.equal(marca.clases.has('oculto'), false);
});

test('una alerta vista que expira se olvida: si vuelve a aparecer con el flujo plegado, es nueva otra vez', async () => {
  let ids = ['y1', 'y2'];
  const { marca, elementos, otraLectura } = await montar(() => monitorConIds(ids));
  elementos.get('flujo-boton')?.setAttribute('aria-expanded', 'true');
  elementos.get('flujo-boton')?.disparar('click');
  elementos.get('flujo-boton')?.setAttribute('aria-expanded', 'false');
  ids = ['y2'];
  await otraLectura();
  assert.equal(marca.clases.has('oculto'), true, 'y2 sigue vista');
  ids = ['y1', 'y2'];
  await otraLectura();
  assert.equal(marca.clases.has('oculto'), false, 'y1 expiró y ya no se recuerda: vuelve a ser nueva');
});

test('una alerta ya vista que sigue presente no vuelve a marcar', async () => {
  const { marca, elementos, otraLectura } = await montar(() => monitorConIds(['z1']));
  elementos.get('flujo-boton')?.setAttribute('aria-expanded', 'true');
  elementos.get('flujo-boton')?.disparar('click');
  elementos.get('flujo-boton')?.setAttribute('aria-expanded', 'false');
  await otraLectura();
  assert.equal(marca.clases.has('oculto'), true);
});

test('una lectura fallida limpia las filas rojas de alertas de Flujo (no quedan alertas viejas)', async () => {
  let cuerpo = TEXTO;
  const { elementos, otraLectura } = await montar(() => cuerpo);
  const lista = /** @type {any} */ (elementos.get('flujo-alertas'));
  assert.equal(lista.clases.has('oculto'), false, 'con alertas en el monitor hay filas');
  assert.equal(lista.children.length > 0, true);
  cuerpo = 'esto no es JSON';
  await otraLectura();
  assert.equal(lista.children.length, 0, 'la lectura fallida quita las filas');
  assert.equal(lista.clases.has('oculto'), true);
});
