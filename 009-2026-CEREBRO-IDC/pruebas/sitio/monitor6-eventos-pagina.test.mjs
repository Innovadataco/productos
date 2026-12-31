// @ts-check
/**
 * Eventos de [008] en la pagina (Fabrica, 30-12-B): los eventos de [008] conservan proyecto '008' y titulo null (la lista de proyectos del monitor la incluye; el historial publico no).
 * Se prueba que la tira de 24 h, el Historial / Tareas del panel y el filtro por proyecto los cuentan al filtrar por 008, no los cuentan en el filtro de otro proyecto
 * y los muestran en «Todos»; y que un evento de proyecto null (areas sin proyecto) sigue valiendo: sale en «Todos» y en ningun filtro de proyecto.
 * No depende del contenido de los eventos del fixture: los eventos de esta prueba son propios.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leerMonitor, tira24h, historial } from '../../sitio/app/monitor-modelo.mjs';
import { pintarMonitor } from '../../sitio/app/monitor-pintar.mjs';
import { pintarLateral } from '../../sitio/app/monitor-lateral.mjs';
import { crearDocMonitor } from './monitor-doc.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const SIN_TEMPORIZADOR = (/** @type {() => void} */ _fn, /** @type {number} */ _ms) => () => {};
const MIN_VIEJO = 13;
const MIN_TAREA = 47;
const MIN_SIN_PROYECTO = 91;
const MIN_NUEVE = 29;

/** @param {string} id @param {string | null} proyecto @param {string} tipo @param {number} hace */
const evento = (id, proyecto, tipo, hace) => ({ id, hace_min: hace, proyecto, tipo, titulo: null, de: null, para: null, origen: 'dato' });
const EVENTOS = Object.freeze([
  evento('e31', '008', 'COMMIT', MIN_VIEJO), evento('e32', '008', 'DECISION', MIN_TAREA), evento('e33', null, 'PROGRAMADA', MIN_SIN_PROYECTO), evento('e34', '009', 'CI', MIN_NUEVE),
]);

/** @returns {any} */
function leer() {
  const o = JSON.parse(TEXTO);
  o.eventos = EVENTOS.map((e) => ({ ...e }));
  const r = leerMonitor(JSON.stringify(o));
  assert.equal(r.ok, true);
  return /** @type {any} */ (r).monitor;
}
/** @param {number[]} horas @returns {number} */
const total = (horas) => horas.reduce((a, b) => a + b, 0);

test('leerMonitor: un evento de [008] con titulo null llega con proyecto «008» y sin titulo (no se rompe ni se descarta)', () => {
  const m = leer();
  assert.deepEqual(m.eventos.filter((/** @type {any} */ e) => e.proyecto === '008').map((/** @type {any} */ e) => [e.id, e.titulo]), [['e31', ''], ['e32', '']]);
  assert.equal(m.eventos.length, 4);
});

test('tira de 24 h: «Todos» cuenta los 4 eventos; el filtro 008 cuenta los 2 de [008]; el de 009, solo el suyo; un proyecto sin eventos, ninguno', () => {
  const m = leer();
  assert.equal(total(tira24h(m.eventos, null)), 4);
  assert.equal(total(tira24h(m.eventos, '008')), 2);
  assert.equal(total(tira24h(m.eventos, '009')), 1);
  assert.equal(total(tira24h(m.eventos, '002')), 0);
  assert.equal(tira24h(m.eventos, '008').length, 24);
});

test('historial y tareas: el filtro 008 muestra los eventos de [008] con su etiqueta de tipo; el evento sin proyecto solo sale en «Todos»', () => {
  const m = leer();
  assert.deepEqual(historial(m.eventos, '008').map((e) => [e.id, e.texto, e.proyecto]), [['e31', 'Commit', '008'], ['e32', 'Decisión', '008']]);
  assert.deepEqual(historial(m.eventos, null).map((e) => e.id), ['e31', 'e34', 'e32', 'e33']);
  for (const id of ['002', '006', '007', '008', '009', '010']) assert.equal(historial(m.eventos, id).some((e) => e.id === 'e33'), false, `e33 (proyecto null) no sale en el filtro ${id}`);
  assert.equal(historial(m.eventos, '008').some((e) => e.proyecto === null), false);
});

test('panel lateral con filtro 008: la tira, el Historial y las Tareas muestran los eventos de [008]; en «Todos» salen todos y sin «null»', () => {
  const d = crearDocMonitor();
  const m = leer();
  pintarMonitor(d.doc, m, { filtro: '008', cambios: [], programar: SIN_TEMPORIZADOR });
  pintarLateral(d.doc, m, '008');
  assert.match(d.el('mv-tira').atributos['aria-label'], /: 2 en total$/);
  assert.equal(d.el('mv-hist').conClase('mv-item').length, 2);
  assert.deepEqual(d.el('mv-tareas').conClase('mv-item-t').map((e) => e.textContent), ['Decisión']);
  pintarLateral(d.doc, m, null);
  assert.match(d.el('mv-tira').atributos['aria-label'], /: 4 en total$/);
  assert.equal(d.el('mv-hist').conClase('mv-item').length, 4);
  pintarLateral(d.doc, m, '009');
  assert.equal(d.el('mv-hist').conClase('mv-item').length, 1);
  assert.doesNotMatch([d.el('mv-hist'), d.el('mv-tareas'), d.el('mv-tira')].map((e) => e.todoElTexto() + (e.atributos['aria-label'] ?? '')).join('\n'), /\bnull\b|\bundefined\b/);
});

test('eventos con un proyecto que ya no viene en la lista de proyectos: la tira y el historial no se rompen ni lo cuentan en otro filtro', () => {
  const d = crearDocMonitor();
  const o = JSON.parse(TEXTO);
  o.proyectos = o.proyectos.filter((/** @type {any} */ p) => p.id !== '008');
  o.eventos = EVENTOS.map((e) => ({ ...e }));
  const r = leerMonitor(JSON.stringify(o));
  assert.equal(r.ok, true);
  const m = /** @type {any} */ (r).monitor;
  assert.doesNotThrow(() => pintarMonitor(d.doc, m, { filtro: null, cambios: [], programar: SIN_TEMPORIZADOR }));
  assert.doesNotThrow(() => pintarLateral(d.doc, m, null));
  assert.equal(d.el('mv-hist').conClase('mv-item').length, 4, 'en «Todos» siguen los 4');
  assert.equal(total(tira24h(m.eventos, '009')), 1);
});
