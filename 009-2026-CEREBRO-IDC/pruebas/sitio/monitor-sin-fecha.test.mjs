// @ts-check
/**
 * Una fila SIN fecha deja de decir «actualizado —»: en la pastilla del tablero (mapa) no se pinta la linea de la fecha y en el panel / ficha del proyecto
 * no hay fila «Actualizado»; con fecha se pinta como siempre («actualizado dd-mm» y «Actualizado dd-mm»). La linea vuelve sola cuando la fecha vuelve.
 * Una fecha mal escrita cuenta como sin fecha. Datos inventados: el monitor sale del fixture ficticio, cambiado en memoria.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leerMonitor } from '../../sitio/app/monitor-modelo.mjs';
import { pintarMonitor } from '../../sitio/app/monitor-pintar.mjs';
import { pintarLateral } from '../../sitio/app/monitor-lateral.mjs';
import { crearDocMonitor } from './monitor-doc.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const SIN_TEMPORIZADOR = (/** @type {() => void} */ _fn, /** @type {number} */ _ms) => () => {};
const FECHA_HOSTIL = ['', 'ayer', '17-12', '2026-12-17T10:00:00Z', ' '];
/** @param {(o: any) => void} [mutar] @returns {any} */
const leer = (mutar) => { const o = JSON.parse(TEXTO); mutar?.(o); const r = leerMonitor(JSON.stringify(o)); assert.equal(r.ok, true); return /** @type {any} */ (r).monitor; };
/** @param {any} d @param {any} m */
const pintar = (d, m) => pintarMonitor(d.doc, m, { filtro: null, cambios: [], programar: SIN_TEMPORIZADOR });
/** @param {any} d @param {string} id */
const pastilla = (d, id) => d.el('mv-bandas').conClase('mv-pastilla').find((/** @type {any} */ b) => b.atributos['data-id'] === id);
/** @param {any} d @returns {string[]} */
const clavesDelDetalle = (d) => d.el('mv-detalle').hijos.map((/** @type {any} */ f) => f.hijos[0].textContent);

test('una pastilla con fecha pinta la linea «actualizado dd-mm» como siempre', () => {
  const d = crearDocMonitor();
  pintar(d, leer());
  assert.equal(pastilla(d, '009').conClase('mv-pf').length, 1);
  assert.equal(pastilla(d, '009').conClase('mv-pf')[0].textContent, 'actualizado 17-12');
});

test('una pastilla SIN fecha no pinta la linea: ni «actualizado» ni la raya', () => {
  const d = crearDocMonitor();
  pintar(d, leer((o) => { o.proyectos[4].fecha = ''; }));
  const p = pastilla(d, '009');
  assert.equal(p.conClase('mv-pf').length, 0, 'sin la linea');
  assert.equal(p.conClase('mv-pfr').length, 0);
  assert.equal(p.conClase('mv-pfd').length, 0);
  assert.doesNotMatch(p.todoElTexto(), /actualizado/i);
  assert.doesNotMatch(p.todoElTexto(), /—/, 'ni la raya de una fecha vacia');
  assert.equal(p.conClase('mv-pt')[0].textContent.length > 0, true, 'el titulo sigue');
  assert.match(p.atributos['aria-label'], /sin fecha$/, 'el nombre accesible sigue diciendo que no hay fecha');
});

test('una fecha mal escrita cuenta como sin fecha: la linea no se pinta', () => {
  for (const fecha of FECHA_HOSTIL) {
    const d = crearDocMonitor();
    assert.doesNotThrow(() => pintar(d, leer((o) => { o.proyectos[4].fecha = fecha; })), JSON.stringify(fecha));
    assert.equal(pastilla(d, '009').conClase('mv-pf').length, 0, JSON.stringify(fecha));
    assert.doesNotMatch(pastilla(d, '009').todoElTexto(), /actualizado/i, JSON.stringify(fecha));
  }
});

test('con la fecha otra vez la linea vuelve en la MISMA pastilla, y al quitarla se va; sin repetirse', () => {
  const d = crearDocMonitor();
  pintar(d, leer());
  const pastillaInicial = pastilla(d, '009');
  pintar(d, leer((o) => { o.proyectos[4].fecha = ''; }));
  assert.equal(pastilla(d, '009'), pastillaInicial, 'la misma pastilla (no se recrea)');
  assert.equal(pastilla(d, '009').conClase('mv-pf').length, 0);
  pintar(d, leer());
  assert.equal(pastilla(d, '009').conClase('mv-pf').length, 1, 'una sola linea');
  assert.equal(pastilla(d, '009').conClase('mv-pf')[0].textContent, 'actualizado 17-12');
  pintar(d, leer((o) => { o.proyectos[4].fecha = '2026-12-02'; }));
  assert.equal(pastilla(d, '009').conClase('mv-pf').length, 1);
  assert.equal(pastilla(d, '009').conClase('mv-pf')[0].textContent, 'actualizado 02-12');
  pintar(d, leer((o) => { o.proyectos[4].fecha = ''; }));
  assert.equal(pastilla(d, '009').conClase('mv-pf').length, 0);
});

test('solo se quita la linea de la fila sin fecha: las demas pastillas con fecha la conservan', () => {
  const d = crearDocMonitor();
  const m = leer((o) => { o.proyectos[4].fecha = ''; });
  pintar(d, m);
  const pastillas = m.proyectos.map((/** @type {any} */ p) => [p, pastilla(d, p.id)]).filter(([, el]) => el !== undefined);
  assert.ok(pastillas.some(([p]) => p.id === '009') && pastillas.length > 1);
  for (const [p, el] of pastillas) {
    const conFecha = /^\d{4}-\d\d-\d\d$/.test(p.fecha);
    assert.equal(el.conClase('mv-pf').length, conFecha ? 1 : 0, p.id);
    if (conFecha) assert.match(el.conClase('mv-pf')[0].textContent, /^actualizado \d\d-\d\d$/);
  }
  assert.ok(pastillas.some(([p]) => /^\d{4}-\d\d-\d\d$/.test(p.fecha)), 'hay pastillas con fecha');
});

test('panel / ficha: sin fecha no hay fila «Actualizado»; con fecha, «Actualizado dd-mm» como siempre; el Hito y la Version no cambian', () => {
  const d = crearDocMonitor();
  pintarLateral(d.doc, leer(), '009');
  assert.equal(clavesDelDetalle(d).includes('Actualizado'), true);
  assert.deepEqual(d.el('mv-detalle').hijos.filter((/** @type {any} */ f) => f.hijos[0].textContent === 'Actualizado').map((/** @type {any} */ f) => f.hijos[1].textContent), ['17-12']);
  pintarLateral(d.doc, leer((o) => { o.proyectos[4].fecha = ''; }), '009');
  assert.equal(clavesDelDetalle(d).includes('Actualizado'), false);
  assert.equal(clavesDelDetalle(d).includes('Hito'), true, 'el hito sigue');
  assert.doesNotMatch(d.el('mv-detalle').todoElTexto(), /Actualizado/);
  pintarLateral(d.doc, leer((o) => { o.proyectos[4].fecha = 'ayer'; }), '009');
  assert.equal(clavesDelDetalle(d).includes('Actualizado'), false, 'una fecha mal escrita tampoco');
  pintarLateral(d.doc, leer(), '009');
  assert.equal(clavesDelDetalle(d).includes('Actualizado'), true, 'la fila vuelve con la fecha');
  assert.equal(clavesDelDetalle(d).filter((/** @type {string} */ k) => k === 'Actualizado').length, 1);
});

test('en todo lo que se pinta con una fila sin fecha no aparece «actualizado —»', () => {
  const d = crearDocMonitor();
  const m = leer((o) => { for (const p of o.proyectos) p.fecha = ''; });
  pintar(d, m);
  pintarLateral(d.doc, m, '009');
  const todo = [d.el('mv-bandas').todoElTexto(), d.el('mv-detalle').todoElTexto(), d.el('mv-filas').todoElTexto()].join('\n');
  assert.doesNotMatch(todo, /actualizado\s*—/i);
  assert.doesNotMatch(todo, /actualizado/i);
});
