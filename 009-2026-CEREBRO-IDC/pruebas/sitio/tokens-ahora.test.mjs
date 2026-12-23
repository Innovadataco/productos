// @ts-check
/**
 * (c) La cifra «Ahora» es UNA sola: con el mismo monitor.json, el Inicio y Control de operación escriben exactamente el mismo texto.
 * Con tokens «calculando» las dos dicen «calculando…» (nunca 0) y con tokens null «sin dato». Se montan las dos pantallas completas
 * (Inicio con su documento falso y Control de operación con el de index.html) sobre la misma respuesta.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { iniciarHome } from '../../sitio/app/home-app.mjs';
import { iniciarTokens } from '../../sitio/app/tokens-app.mjs';
import { crearDocHome } from './home-doc.mjs';
import { crearDocFalso } from './doc-falso.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const APP = fileURLToPath(new URL('../../sitio/app/', import.meta.url));
const MILLON = 10 ** 6;
const AHORA = Date.parse('2026-12-17T10:22:00-05:00');

/** @param {string} cuerpo @param {boolean} [ok] */
const respuesta = (cuerpo, ok = true) => async () => ({ ok, status: ok ? 200 : 500, headers: { get: () => null }, text: async () => cuerpo });
const temporizador = () => (/** @type {() => void} */ _fn, /** @type {number} */ _ms) => () => {};

/** Monta las dos pantallas sobre la misma respuesta y espera su primera lectura. @param {string} cuerpo @param {boolean} [ok] */
async function montarAmbas(cuerpo, ok = true) {
  const inicio = crearDocHome();
  const home = iniciarHome({ doc: inicio.doc, pedir: respuesta(cuerpo, ok), ahora: () => AHORA, unaVez: temporizador(), cadaIntervalo: temporizador(), leerUltimo: () => null });
  const control = crearDocFalso();
  const tokens = iniciarTokens({ doc: control.doc, pedir: respuesta(cuerpo, ok), unaVez: temporizador() });
  await home.ciclo.espera();
  await tokens.ciclo.espera();
  return { inicio, control };
}
/** @param {(t: any) => any} cambio @returns {string} el monitor.json con `tokens` cambiado */
const conTokens = (cambio) => { const o = JSON.parse(TEXTO); o.tokens = cambio(o.tokens); return JSON.stringify(o); };
const ahoraDe = (/** @type {Awaited<ReturnType<typeof montarAmbas>>} */ { inicio, control }) => [inicio.el('home-tk-ahora').textContent, control.elementos.get('tk-ahora')?.textContent];

test('«Ahora» es el mismo texto en el Inicio y en Control de operación para el mismo monitor.json', async () => {
  const casos = [
    [TEXTO, '284.000'],
    [conTokens((t) => ({ ...t, ahora_por_minuto: 0 })), '0'],
    [conTokens((t) => ({ ...t, ahora_por_minuto: (1 * 1000 + 234) * 1000 + 567 })), '1.234.567'],
    [conTokens((t) => ({ ...t, ahora_por_minuto: 2 * MILLON })), '2.000.000'],
  ];
  for (const [cuerpo, esperado] of casos) {
    const [inicio, control] = ahoraDe(await montarAmbas(cuerpo));
    assert.equal(inicio, control);
    assert.equal(inicio, esperado);
  }
});

test('con tokens «calculando» las dos pantallas dicen «calculando…», nunca 0; con tokens null o sin leer el monitor, «sin dato»', async () => {
  const calculando = ahoraDe(await montarAmbas(conTokens(() => ({ fuente: 'claude-code-mac', calculando: true }))));
  assert.deepEqual(calculando, ['calculando…', 'calculando…']);
  const nulo = ahoraDe(await montarAmbas(conTokens(() => null)));
  assert.deepEqual(nulo, ['sin dato', 'sin dato']);
  const sinTokens = ahoraDe(await montarAmbas(JSON.stringify({ ...JSON.parse(TEXTO), tokens: { fuente: 'claude-code-mac', ahora_por_minuto: 'x' } })));
  assert.deepEqual(sinTokens, ['sin dato', 'sin dato'], 'un bloque que no cumple el contrato es «sin dato»');
  const fallo = ahoraDe(await montarAmbas('no es json'));
  assert.deepEqual(fallo, ['sin dato', 'sin dato'], 'si el monitor no se puede leer, tampoco hay cifra');
  const caido = ahoraDe(await montarAmbas('', false));
  assert.deepEqual(caido, ['sin dato', 'sin dato']);
});

test('las cifras del Inicio (Ahora y hoy) son las del panel de Control de operación; el mes es solo del Inicio', async () => {
  const datos = await montarAmbas(TEXTO);
  assert.equal(datos.inicio.el('home-tk-hoy').textContent, datos.control.elementos.get('rr-hoy')?.textContent, 'hoy: el total por rol del día es el del Inicio');
  const calculando = await montarAmbas(conTokens(() => ({ fuente: 'claude-code-mac', calculando: true })));
  assert.equal(calculando.inicio.el('home-tk-hoy').textContent, 'calculando…');
  assert.equal(calculando.control.elementos.get('rr-sindato')?.textContent, 'Por rol: calculando…');
  const { inicio } = await montarAmbas(TEXTO);
  assert.deepEqual([inicio.el('home-tk-hoy').textContent, inicio.el('home-tk-mes').textContent, inicio.el('home-tk-mes-rotulo').textContent], ['5,0 M', '63,5 M', 'Diciembre']);
});

test('antes de la primera lectura las dos pantallas dicen «cargando», no 0', () => {
  const inicio = crearDocHome();
  iniciarHome({ doc: inicio.doc, pedir: () => new Promise(() => {}), ahora: () => AHORA, unaVez: temporizador(), cadaIntervalo: temporizador(), leerUltimo: () => null });
  const control = crearDocFalso();
  iniciarTokens({ doc: control.doc, pedir: () => new Promise(() => {}), unaVez: temporizador() });
  assert.equal(inicio.el('home-tk-ahora').textContent, 'cargando');
  assert.equal(control.elementos.get('tk-ahora')?.textContent, 'cargando');
});

test('un solo cálculo: solo tokens-lectura (lo lee) y tokens-modelo (lo calcula) nombran `ahoraPorMinuto`; las dos pantallas pintan con `pintarAhora`', () => {
  const nombran = readdirSync(APP).filter((f) => f.endsWith('.mjs') && readFileSync(join(APP, f), 'utf8').includes('ahoraPorMinuto')).sort();
  assert.deepEqual(nombran, ['tokens-lectura.mjs', 'tokens-modelo.mjs']);
  for (const f of ['tokens-pintar.mjs', 'tokens-inicio.mjs']) assert.match(readFileSync(join(APP, f), 'utf8'), /pintarAhora\(/, f);
});
