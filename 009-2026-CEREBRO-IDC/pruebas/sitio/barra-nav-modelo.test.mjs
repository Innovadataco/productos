// @ts-check
/** Modelo de la barra de tableros: pagina actual, teclas 0/1/2 con todos sus filtros y estado «En vivo» en los bordes. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paginaActual, esEditable, hayPanelAbierto, destinoDeTecla, estadoVivo, estadoDesdePagina, TEXTO_SIN_DATOS } from '../../sitio/app/barra-nav-modelo.mjs';
import { SIN_DATOS_MS } from '../../sitio/app/barra.mjs';
import { ADELANTO_MAXIMO_MS, leerGenerada, MS_MINUTO } from '../../sitio/app/hora.mjs';
import { crearDocBarra, tecla, ElBarra } from './barra-doc.mjs';
import { cargarMutado } from './mutar.mjs';

const PANEL_ABIERTO = { panelAbierto: true };
const PANEL_CERRADO = { panelAbierto: false };
const GENERADA = '2026-12-17T10:20-05:00';
const EPOCA = Number(leerGenerada(GENERADA).ok ? /** @type {any} */ (leerGenerada(GENERADA)).epocaMs : NaN);

/** @param {string} etiqueta @param {Record<string, unknown>} [props] */
const elemento = (etiqueta, props = {}) => Object.assign(new ElBarra(etiqueta, []), props);

test('paginaActual: cada pagina se reconoce por su propio id y cualquier otra da null', () => {
  assert.equal(paginaActual(crearDocBarra({ ids: ['home-saludo'] }).doc), 'inicio');
  assert.equal(paginaActual(crearDocBarra({ ids: ['titulo-pagina', 'fondo'] }).doc), 'operacion');
  assert.equal(paginaActual(crearDocBarra({ ids: ['mv-titulo'] }).doc), 'mapa');
  assert.equal(paginaActual(crearDocBarra({ ids: ['otra-cosa'] }).doc), null);
  assert.equal(paginaActual(crearDocBarra().doc), null);
  assert.equal(paginaActual(null), null);
  assert.equal(paginaActual({}), null);
});

test('esEditable: input, textarea, select y contenteditable si; boton, enlace, null y otros no', () => {
  for (const e of ['input', 'textarea', 'select']) assert.equal(esEditable(elemento(e)), true, e);
  assert.equal(esEditable(elemento('div', { isContentEditable: true })), true);
  assert.equal(esEditable(elemento('INPUT')), true, 'etiqueta en mayusculas del navegador');
  for (const e of ['button', 'a', 'div', 'body']) assert.equal(esEditable(elemento(e)), false, e);
  for (const v of [null, undefined, {}, 'input', 0]) assert.equal(esEditable(/** @type {any} */ (v)), false);
});

test('hayPanelAbierto: #fondo[inert], #mv-fondo[inert], dialog[open] y aria-modal cuentan; sin nada, no', () => {
  assert.equal(hayPanelAbierto(crearDocBarra({ ids: ['fondo', 'mv-fondo'] }).doc), false);
  assert.equal(hayPanelAbierto(crearDocBarra().doc), false);
  const a = crearDocBarra({ ids: ['fondo'] });
  a.el('fondo').setAttribute('inert', '');
  assert.equal(hayPanelAbierto(a.doc), true, '#fondo inert');
  const b = crearDocBarra({ ids: ['mv-fondo'] });
  b.el('mv-fondo').setAttribute('inert', '');
  assert.equal(hayPanelAbierto(b.doc), true, '#mv-fondo inert');
  const c = crearDocBarra({ ids: ['x'] });
  c.el('x').etiqueta = 'dialog';
  assert.equal(hayPanelAbierto(c.doc), false, 'dialog cerrado');
  c.el('x').setAttribute('open', '');
  assert.equal(hayPanelAbierto(c.doc), true, 'dialog[open]');
  const d = crearDocBarra({ ids: ['y'] });
  d.el('y').setAttribute('aria-modal', 'true');
  assert.equal(hayPanelAbierto(d.doc), true, 'aria-modal');
  d.el('y').setAttribute('aria-modal', 'false');
  assert.equal(hayPanelAbierto(d.doc), false, 'aria-modal false');
});

test('destinoDeTecla: 0, 1 y 2 llevan a inicio, operacion y mapa con href y tecla del contrato', () => {
  const destinos = ['0', '1', '2'].map((k) => destinoDeTecla(tecla(k), PANEL_CERRADO));
  assert.deepEqual(destinos.map((t) => t?.id), ['inicio', 'operacion', 'mapa']);
  assert.deepEqual(destinos.map((t) => t?.href), ['./', 'index.html', 'monitor.html']);
});

test('destinoDeTecla: cualquier otra tecla da null (3, letras, Escape, Enter, espacio, vacio, indefinida, mas de un caracter)', () => {
  for (const k of ['3', '9', 'a', 'A', 'Escape', 'Enter', ' ', '', '00', '10', 'Tab', 'ArrowUp', 'Numpad1', '__proto__', 'constructor']) {
    assert.equal(destinoDeTecla(tecla(k), PANEL_CERRADO), null, JSON.stringify(k));
  }
  assert.equal(destinoDeTecla(tecla(/** @type {any} */ (undefined)), PANEL_CERRADO), null);
  assert.equal(destinoDeTecla(/** @type {any} */ ({}), PANEL_CERRADO), null);
  assert.equal(destinoDeTecla(/** @type {any} */ (null), PANEL_CERRADO), null);
});

test('destinoDeTecla: con Ctrl, Alt, Meta o Shift no hace nada (cada una por separado y juntas)', () => {
  for (const m of ['ctrlKey', 'altKey', 'metaKey', 'shiftKey']) {
    for (const k of ['0', '1', '2']) assert.equal(destinoDeTecla(tecla(k, { [m]: true }), PANEL_CERRADO), null, `${m} ${k}`);
  }
  assert.equal(destinoDeTecla(tecla('1', { ctrlKey: true, altKey: true, metaKey: true, shiftKey: true }), PANEL_CERRADO), null);
});

test('destinoDeTecla: no actua durante una composicion de texto, con el evento ya atendido ni con la tecla repetida', () => {
  assert.equal(destinoDeTecla(tecla('1', { isComposing: true }), PANEL_CERRADO), null);
  assert.equal(destinoDeTecla(tecla('1', { defaultPrevented: true }), PANEL_CERRADO), null);
  assert.equal(destinoDeTecla(tecla('1', { repeat: true }), PANEL_CERRADO), null);
});

test('destinoDeTecla: dentro de input, textarea, select o contenteditable no actua; en un boton o enlace si', () => {
  for (const e of [elemento('input'), elemento('textarea'), elemento('select'), elemento('div', { isContentEditable: true })]) {
    assert.equal(destinoDeTecla(tecla('1', { target: e }), PANEL_CERRADO), null, e.etiqueta);
  }
  assert.equal(destinoDeTecla(tecla('1', { target: elemento('button') }), PANEL_CERRADO)?.id, 'operacion');
  assert.equal(destinoDeTecla(tecla('2', { target: elemento('a') }), PANEL_CERRADO)?.id, 'mapa');
});

test('destinoDeTecla: con un panel abierto no actua; y si no se sabe si hay panel, tampoco (falla cerrado)', () => {
  for (const k of ['0', '1', '2']) assert.equal(destinoDeTecla(tecla(k), PANEL_ABIERTO), null, k);
  assert.equal(destinoDeTecla(tecla('1')), null);
  assert.equal(destinoDeTecla(tecla('1'), /** @type {any} */ ({})), null);
});

test('mutacion: sin el filtro de Ctrl/Alt/Meta/Shift, Ctrl+1 navegaria (la matriz de arriba lo detecta)', async () => {
  const filtro = 'if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return null;';
  const malo = await cargarMutado('barra-nav-modelo.mjs', [[filtro, '']]);
  assert.equal(malo.destinoDeTecla(tecla('1', { ctrlKey: true }), PANEL_CERRADO)?.id, 'operacion', 'la mutacion deja pasar Ctrl+1');
  assert.equal(destinoDeTecla(tecla('1', { ctrlKey: true }), PANEL_CERRADO), null);
});

test('mutacion: sin mirar panelAbierto, la tecla 1 cerraria el panel abierto y navegaria', async () => {
  const malo = await cargarMutado('barra-nav-modelo.mjs', [['if (panelAbierto !== false) return null;', '']]);
  assert.equal(malo.destinoDeTecla(tecla('1'), PANEL_ABIERTO)?.id, 'operacion', 'la mutacion ignora el panel');
  assert.equal(destinoDeTecla(tecla('1'), PANEL_ABIERTO), null);
});

test('mutacion: sin el filtro de campos editables, escribir un 1 en un input navegaria', async () => {
  const malo = await cargarMutado('barra-nav-modelo.mjs', [['if (esEditable(e.target)) return null;', '']]);
  assert.equal(malo.destinoDeTecla(tecla('1', { target: elemento('input') }), PANEL_CERRADO)?.id, 'operacion');
  assert.equal(destinoDeTecla(tecla('1', { target: elemento('input') }), PANEL_CERRADO), null);
});

test('estadoVivo: foto de hace 0 min, en vivo con la hora de Bogota; la hora sale de generada, no del reloj', () => {
  assert.deepEqual(estadoVivo({ generada: GENERADA, ahoraMs: EPOCA }), { texto: 'En vivo · foto de 10:20' });
  assert.deepEqual(estadoVivo({ generada: '2026-12-17T23:59-05:00', ahoraMs: Date.parse('2026-12-18T04:59:00Z') }), { texto: 'En vivo · foto de 23:59' });
  assert.deepEqual(estadoVivo({ generada: '2026-12-18T00:00-05:00', ahoraMs: Date.parse('2026-12-18T05:00:00Z') }), { texto: 'En vivo · foto de 00:00' });
});

test('estadoVivo: exactamente SIN_DATOS_MS sigue en vivo; un milisegundo mas es SIN DATOS (el tope es de 3 min)', () => {
  assert.equal(SIN_DATOS_MS, 3 * MS_MINUTO);
  assert.equal(estadoVivo({ generada: GENERADA, ahoraMs: EPOCA + SIN_DATOS_MS - 1 }).texto, 'En vivo · foto de 10:20');
  assert.equal(estadoVivo({ generada: GENERADA, ahoraMs: EPOCA + SIN_DATOS_MS }).texto, 'En vivo · foto de 10:20');
  assert.equal(estadoVivo({ generada: GENERADA, ahoraMs: EPOCA + SIN_DATOS_MS + 1 }).texto, 'SIN DATOS');
  assert.equal(TEXTO_SIN_DATOS, 'SIN DATOS');
});

test('estadoVivo: una foto adelantada del reloj (mas de 5 min) es SIN DATOS; 5 min exactos aun no', () => {
  assert.equal(estadoVivo({ generada: GENERADA, ahoraMs: EPOCA - ADELANTO_MAXIMO_MS }).texto, 'En vivo · foto de 10:20');
  assert.equal(estadoVivo({ generada: GENERADA, ahoraMs: EPOCA - ADELANTO_MAXIMO_MS - 1 }).texto, 'SIN DATOS');
});

test('estadoVivo: generada invalida o reloj invalido es SIN DATOS (nunca un texto inventado)', () => {
  for (const g of [null, undefined, '', 'x', 123, {}, '2026-12-17T10:20Z', '2026-12-17T10:20:00-05:00', '2026-02-30T10:20-05:00', '2026-12-17T25:00-05:00', '2026-12-17T10:20-04:00']) {
    assert.deepEqual(estadoVivo({ generada: /** @type {any} */ (g), ahoraMs: EPOCA }), { texto: 'SIN DATOS' }, String(g));
  }
  for (const a of [NaN, Infinity, -Infinity, '1', null, undefined]) {
    assert.deepEqual(estadoVivo({ generada: GENERADA, ahoraMs: /** @type {any} */ (a) }), { texto: 'SIN DATOS' }, String(a));
  }
});

test('estadoDesdePagina: copia la hora del estado de index.html (EN VIVO, o Reconectando con foto fresca); SIN DATOS y lo raro, SIN DATOS; vacio queda vacio', () => {
  assert.deepEqual(estadoDesdePagina('EN VIVO · foto 10:20'), { texto: 'En vivo · foto de 10:20' });
  assert.deepEqual(estadoDesdePagina('RECONECTANDO · foto 09:05'), { texto: 'Reconectando · foto de 09:05' }, 'B9: no se presenta como En vivo');
  assert.deepEqual(estadoDesdePagina('SIN DATOS DESDE 10:20'), { texto: 'SIN DATOS' });
  for (const t of ['EN VIVO · foto 25:00', 'EN VIVO · foto 10:60', 'EN VIVO · foto', 'otra cosa', 'EN VIVO · foto 10:20 extra', 'en vivo · foto 10:20', null, undefined, 5]) {
    assert.deepEqual(estadoDesdePagina(/** @type {any} */ (t)), { texto: 'SIN DATOS' }, String(t));
  }
  assert.deepEqual(estadoDesdePagina(''), { texto: '' });
  assert.deepEqual(estadoDesdePagina('  '), { texto: '' });
});
