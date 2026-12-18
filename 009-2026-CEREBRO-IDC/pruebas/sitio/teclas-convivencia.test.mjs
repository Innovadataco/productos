// @ts-check
/** Convivencia de teclado: las teclas 0/1/2 de la barra y el Escape de la consola y del Mapa no se pisan. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { iniciarBarra } from '../../sitio/app/barra-nav.mjs';
import { instalarEscape } from '../../sitio/app/pintar.mjs';
import { abrirPanel, panelAbierto } from '../../sitio/app/panel.mjs';
import { iniciarMonitor } from '../../sitio/app/monitor-app.mjs';
import { lateralAbierto } from '../../sitio/app/monitor-panel.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { crearDocFalso } from './doc-falso.mjs';
import { crearDocMonitor } from './monitor-doc.mjs';
import { tecla } from './barra-doc.mjs';
import { cargarMutado } from './mutar.mjs';

const APP = fileURLToPath(new URL('../../sitio/app/', import.meta.url));
const TEXTO_MONITOR = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');

/** Entorno de la barra sin red ni temporizadores reales. @param {any} doc @param {string[]} navegados */
const entorno = (doc, navegados) => ({
  doc,
  pedir: async () => { throw new Error('sin red'); },
  validar: validarFoto,
  ahora: () => 0,
  cada: () => () => {},
  unaVez: () => () => {},
  navegar: (/** @type {string} */ href) => { navegados.push(href); },
  observar: () => () => {},
  almacen: () => ({ getItem: () => null, setItem: () => {} }),
});

/** Entrega una tecla al `<nav id="bn">` (el foco esta dentro de la barra), sea cual sea el elemento falso. @param {any} barra @param {string} k */
const alBarra = (barra, k) => { for (const fn of barra.refs.barra.oyentes.keydown ?? []) fn(tecla(k)); };

/** Documento falso con oyentes reales de `keydown` y lo minimo que pide la barra. @param {any} doc */
function conOyentes(doc) {
  const oyentes = /** @type {Record<string, Function[]>} */ ({});
  Object.assign(doc, {
    addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { (oyentes[t] ??= []).push(fn); },
    disparar: (/** @type {string} */ t, /** @type {object} */ ev) => { for (const fn of oyentes[t] ?? []) fn(ev); },
    createElementNS: (/** @type {string} */ _ns, /** @type {string} */ etiqueta) => doc.createElement(etiqueta),
  });
  doc.body.insertBefore = (/** @type {any} */ h) => doc.body.appendChild(h);
  return oyentes;
}

/** @param {boolean} barraPrimero @param {typeof iniciarBarra} [iniciar] la barra real, o una mutada */
function montarConsola(barraPrimero, iniciar = iniciarBarra) {
  const { doc, elementos } = crearDocFalso();
  conOyentes(doc);
  const navegados = /** @type {string[]} */ ([]);
  /** @type {any} */ let barra = null;
  if (barraPrimero) barra = iniciar(entorno(doc, navegados));
  instalarEscape(doc);
  if (!barraPrimero) barra = iniciar(entorno(doc, navegados));
  const abrir = () => abrirPanel(doc, { titulo: 'Panel', construir: () => {} }, elementos.get('mapa'));
  /** Una tecla con el foco dentro de la barra (G3). @param {string} k */
  const enBarra = (k) => alBarra(barra, k);
  return { doc, navegados, abrir, enBarra };
}

for (const barraPrimero of [true, false]) {
  test(`consola (barra ${barraPrimero ? 'antes' : 'despues'} de Escape): con el panel abierto «1» no lo cierra ni navega, y Escape lo cierra sin navegar`, () => {
    const { doc, navegados, abrir, enBarra } = montarConsola(barraPrimero);
    abrir();
    assert.equal(panelAbierto(doc), true);
    for (const k of ['0', '1', '2']) enBarra(k);
    for (const k of ['0', '1', '2']) doc.disparar('keydown', tecla(k));
    assert.equal(panelAbierto(doc), true, 'ninguna tecla de la barra cierra el panel');
    assert.deepEqual(navegados, [], 'ni navega con el panel abierto');
    doc.disparar('keydown', tecla('Escape'));
    assert.equal(panelAbierto(doc), false, 'Escape cierra el panel');
    assert.deepEqual(navegados, [], 'Escape no navega');
  });

  test(`consola (barra ${barraPrimero ? 'antes' : 'despues'} de Escape): con el panel cerrado la barra navega con 0 y 2, y 1 (la pagina actual) no recarga`, () => {
    const { doc, navegados, enBarra } = montarConsola(barraPrimero);
    for (const k of ['0', '1', '2']) doc.disparar('keydown', tecla(k));
    assert.deepEqual(navegados, [], 'con el foco fuera de la barra no navega');
    enBarra('1');
    enBarra('2');
    enBarra('0');
    assert.deepEqual(navegados, ['monitor.html', './']);
  });
}

/** Mapa con su propio Escape (`iniciarMonitor`) y la barra. */
async function montarMapa() {
  const d = crearDocMonitor();
  const oyentes = conOyentes(d.doc);
  const navegados = /** @type {string[]} */ ([]);
  const barra = iniciarBarra(entorno(d.doc, navegados));
  const { ciclo } = iniciarMonitor({
    doc: d.doc,
    pedir: async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => TEXTO_MONITOR }),
    unaVez: () => () => {},
  });
  await ciclo.espera();
  return { ...d, oyentes, navegados, enBarra: (/** @type {string} */ k) => alBarra(barra, k) };
}

test('Mapa: con el panel lateral abierto «2» no lo cierra ni navega, y Escape lo cierra sin navegar; despues «0» navega al Home', async () => {
  const m = await montarMapa();
  m.el('mv-menu').oyentes.click[0]();
  assert.equal(lateralAbierto(m.doc), true);
  for (const k of ['0', '1', '2']) { m.enBarra(k); m.doc.disparar('keydown', tecla(k)); }
  assert.equal(lateralAbierto(m.doc), true, 'las teclas de la barra no cierran el panel');
  assert.deepEqual(m.navegados, []);
  m.doc.disparar('keydown', tecla('Escape'));
  assert.equal(lateralAbierto(m.doc), false, 'Escape cierra el panel');
  assert.deepEqual(m.navegados, [], 'Escape no navega');
  m.enBarra('0');
  m.enBarra('2');
  assert.deepEqual(m.navegados, ['./'], 'cerrado el panel, 0 va al Home y 2 (la pagina actual) no recarga');
});

test('un solo addEventListener(\'keydown\' en los modulos de la barra, y ninguno mas de teclado (keyup, keypress)', () => {
  const modulos = readdirSync(APP).filter((f) => f.startsWith('barra-nav') && f.endsWith('.mjs')).sort();
  assert.deepEqual(modulos, ['barra-nav-modelo.mjs', 'barra-nav-vista.mjs', 'barra-nav.mjs']);
  const cuantos = modulos.map((m) => (readFileSync(join(APP, m), 'utf8').match(/addEventListener\(\s*['"`]keydown['"`]/g) ?? []).length);
  assert.deepEqual(cuantos, [0, 0, 1]);
  const fuente = readFileSync(join(APP, 'barra-nav.mjs'), 'utf8');
  assert.match(fuente, /barra\.addEventListener\('keydown'/, 'G3: el keydown vive en el <nav id="bn">');
  assert.equal(/\bdoc\.addEventListener\(\s*['"`]keydown/.test(fuente), false, 'G3: no hay keydown en el documento');
  for (const m of modulos) assert.equal(/keyup|keypress|onkey/.test(readFileSync(join(APP, m), 'utf8')), false, m);
});

test('los otros keydown del sitio solo atienden Escape (no chocan con 0, 1 y 2)', () => {
  for (const [archivo, patron] of [['pintar.mjs', /e\?\.key !== 'Escape'/], ['monitor-app.mjs', /e\.key === 'Escape'/]]) {
    assert.match(readFileSync(join(APP, /** @type {string} */ (archivo)), 'utf8'), /** @type {RegExp} */ (patron), String(archivo));
  }
});

test('mutacion: si la barra no mirara el panel abierto, «1» navegaria con el panel de la consola abierto', async () => {
  const malo = await cargarMutado('barra-nav.mjs', [['panelAbierto: hayPanelAbierto(doc)', 'panelAbierto: false']]);
  const { navegados, abrir, enBarra } = montarConsola(true, malo.iniciarBarra);
  abrir();
  enBarra('2');
  assert.deepEqual(navegados, ['monitor.html'], 'la mutacion navega con el panel abierto: la prueba de convivencia la detecta');
});
