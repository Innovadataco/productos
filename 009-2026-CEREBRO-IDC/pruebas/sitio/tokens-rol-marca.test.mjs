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
