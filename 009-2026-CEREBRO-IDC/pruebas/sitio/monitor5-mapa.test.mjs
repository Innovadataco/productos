// @ts-check
/**
 * monitor-5 · el Mapa vivo pinta lo nuevo del contrato: la lista de roles que trabajan, la antigüedad de la etapa («hace N», atenuada
 * pasada una hora), la fecha rotulada «actualizado dd-mm» (sin fecha no se pinta la línea) y, en el detalle, el Hito y la Versión (solo si no son null).
 * Datos inventados: el monitor sale del fixture ficticio, cambiado en memoria; el documento es falso y prohíbe innerHTML y estilos.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leerMonitor, HORAS_TIRA } from '../../sitio/app/monitor-modelo.mjs';
import { ETAPA_VIGENTE_MIN } from '../../sitio/esquema/monitor-esquema.mjs';
import { pintarMonitor } from '../../sitio/app/monitor-pintar.mjs';
import { pintarLateral } from '../../sitio/app/monitor-lateral.mjs';
import { crearDocMonitor } from './monitor-doc.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const MIN_HORA = ETAPA_VIGENTE_MIN;
const MIN_DIA = HORAS_TIRA * MIN_HORA;
const VIEJA_MIN = 187;
const VIEJA_DIAS_MIN = MIN_DIA * 3 + 41;
const SIN_TEMPORIZADOR = (/** @type {() => void} */ _fn, /** @type {number} */ _ms) => () => {};
/** @param {(o: any) => void} [mutar] @returns {any} */
const leer = (mutar) => { const o = JSON.parse(TEXTO); mutar?.(o); const r = leerMonitor(JSON.stringify(o)); assert.equal(r.ok, true); return /** @type {any} */ (r).monitor; };
/** @param {any} d @param {any} m */
const pintar = (d, m) => pintarMonitor(d.doc, m, { filtro: null, cambios: [], programar: SIN_TEMPORIZADOR });
/** @param {any} d @param {string} id */
const fila = (d, id) => d.el('mv-filas').hijos.find((/** @type {any} */ li) => li.conClase('mv-ficha')[0]?.atributos['data-id'] === id);
/** El texto del «dd» de la etapa de la fila (el primero de su lista Etapa / Ahora). @param {any} d @param {string} id */
const dEtapa = (d, id) => fila(d, id).conClase('mv-ahora')[0].hijos[0].hijos[1];
/** @param {any} d @param {string} id */
const pastilla = (d, id) => d.el('mv-bandas').conClase('mv-pastilla').find((/** @type {any} */ b) => b.atributos['data-id'] === id);

test('«Trabajando» muestra además los nombres de los roles, separados por « · »; con 0 queda vacía y sin lista (null) también', () => {
  const d = crearDocMonitor();
  pintar(d, leer());
  assert.equal(d.el('mv-c-trabajando').textContent, '2');
  assert.equal(d.el('mv-c-trabajando-roles').textContent, 'Líder de Fábrica · Desarrollo Cerebro');
  pintar(d, leer((o) => { o.contadores.trabajando = 0; o.contadores.trabajando_roles = []; }));
  assert.equal(d.el('mv-c-trabajando-roles').textContent, '');
  pintar(d, leer((o) => { delete o.contadores.trabajando_roles; }));
  assert.equal(d.el('mv-c-trabajando-roles').textContent, '', 'sin lista no se inventan nombres');
  assert.equal(d.el('mv-c-trabajando').textContent, '2', 'el conteo no depende de la lista');
});

test('la etapa de cada proyecto dice «hace N min»; con 60 min o más, «hace N h»; con un día o más, «hace N d»', () => {
  const d = crearDocMonitor();
  pintar(d, leer());
  assert.equal(dEtapa(d, '008').textContent, 'CONSTRUYE · inferido · hace 3 min');
  assert.equal(dEtapa(d, '009').textContent, 'REVISIÓN · inferido · hace 12 min');
  pintar(d, leer((o) => { o.proyectos[4].etapa.hace_min = VIEJA_MIN; }));
  assert.equal(dEtapa(d, '009').textContent, 'REVISIÓN · inferido · hace 3 h');
  pintar(d, leer((o) => { o.proyectos[4].etapa.hace_min = VIEJA_DIAS_MIN; }));
  assert.equal(dEtapa(d, '009').textContent, 'REVISIÓN · inferido · hace 3 d');
});

test('la etapa pasada una hora se atenúa con `mv-vieja` (y el texto ya dice cuánto: no depende del color); hasta la hora, no', () => {
  const d = crearDocMonitor();
  pintar(d, leer((o) => { o.proyectos[4].etapa.hace_min = MIN_HORA; }));
  assert.equal(dEtapa(d, '009').classes.has('mv-vieja'), false, 'justo una hora todavía es vigente');
  pintar(d, leer((o) => { o.proyectos[4].etapa.hace_min = MIN_HORA + 1; }));
  assert.equal(dEtapa(d, '009').classes.has('mv-vieja'), true);
  assert.equal(fila(d, '009').conClase('mv-pil')[0].classes.has('mv-vieja'), true, 'la píldora también se atenúa');
  assert.match(dEtapa(d, '009').textContent, /hace 1 h$/);
  pintar(d, leer());
  assert.equal(dEtapa(d, '009').classes.has('mv-vieja'), false, 'al volver a una señal fresca se quita');
  assert.equal(fila(d, '009').conClase('mv-pil')[0].classes.has('mv-vieja'), false);
});

test('sin antigüedad (hace_min null o etapa sin dato) la etapa se pinta como antes: sin «hace» y sin atenuar', () => {
  const d = crearDocMonitor();
  pintar(d, leer((o) => { o.proyectos[4].etapa.hace_min = null; }));
  assert.equal(dEtapa(d, '009').textContent, 'REVISIÓN · inferido');
  assert.equal(dEtapa(d, '009').classes.has('mv-vieja'), false);
  pintar(d, leer((o) => { o.proyectos[4].etapa = { valor: null, origen: 'sin_dato', hace_min: null }; o.proyectos[4].fase = null; })); // monitor-6: con fase se pinta la fase (monitor6-dueno-fase.test.mjs)
  assert.equal(dEtapa(d, '009').textContent, 'SIN DATO');
  assert.equal(dEtapa(d, '009').classes.has('mv-vieja'), false);
});

test('la fecha de la píldora del tablero se rotula «actualizado dd-mm» (día y mes de Bogotá, sin año); sin fecha, no se pinta la línea', () => {
  const d = crearDocMonitor();
  pintar(d, leer());
  assert.equal(pastilla(d, '009').conClase('mv-pf')[0].textContent, 'actualizado 17-12');
  assert.match(pastilla(d, '009').atributos['aria-label'], /actualizado 17-12$/);
  pintar(d, leer((o) => { o.proyectos[4].fecha = ''; }));
  assert.equal(pastilla(d, '009').conClase('mv-pf').length, 0, 'sin fecha no hay línea «actualizado —»');
  assert.match(pastilla(d, '009').atributos['aria-label'], /sin fecha$/);
});

test('detalle del proyecto: «Actualizado dd-mm», «Hito dd-mm» y, solo del 008, «Versión» con los 12 hex; con hito o versión null no hay fila', () => {
  const d = crearDocMonitor();
  const m = leer();
  pintarLateral(d.doc, m, '008');
  const dl = d.el('mv-detalle');
  const filas = dl.hijos.map((/** @type {any} */ f) => [f.hijos[0].textContent, f.hijos[1].textContent]);
  assert.deepEqual(filas.filter(([k]) => ['Actualizado', 'Hito', 'Versión'].includes(k)), [['Actualizado', '17-12'], ['Hito', '18-12'], ['Versión', '3f9d2c7a41be']]);
  assert.match(filas.find(([k]) => k === 'Etapa')?.[1] ?? '', /hace 3 min$/);
  pintarLateral(d.doc, m, '009');
  const claves = d.el('mv-detalle').hijos.map((/** @type {any} */ f) => f.hijos[0].textContent);
  assert.equal(claves.includes('Versión'), false, 'el 009 no tiene versión (null)');
  assert.equal(claves.includes('Hito'), true);
  pintarLateral(d.doc, leer((o) => { o.proyectos[4].hito = null; }), '009');
  assert.equal(d.el('mv-detalle').hijos.map((/** @type {any} */ f) => f.hijos[0].textContent).includes('Hito'), false);
});

test('lo hostil no rompe el pintado: roles con tope, etapa vieja sin código y fecha mal escrita (sin línea de fecha) nunca lanzan', () => {
  const d = crearDocMonitor();
  const m = leer((o) => { o.proyectos[4].fecha = 'ayer'; o.proyectos[4].etapa.hace_min = -1; o.contadores.trabajando_roles = ['Nadie']; });
  assert.doesNotThrow(() => { pintar(d, m); pintarLateral(d.doc, m, '009'); });
  assert.equal(pastilla(d, '009').conClase('mv-pf').length, 0, 'una fecha mal escrita no pinta «actualizado —»');
  assert.equal(d.el('mv-c-trabajando-roles').textContent, '');
});
