// @ts-check
/** Entrada animada de cada mensaje nuevo del flujo: la marca solo la lleva la fila de un evento que no estaba antes. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pintarVista, pintarSinFoto } from '../../sitio/app/pintar.mjs';
import { armarVista } from '../../sitio/app/vista.mjs';
import { crearDocFalso } from './doc-falso.mjs';

const AHORA = Date.UTC(2026, 11, 17, 15, 22, 0);
/** @param {(f: any) => void} [mutar] */
const vista = (mutar = () => {}) => { const f = JSON.parse(readFileSync(new URL('./foto-pagina.ficticio.json', import.meta.url), 'utf8')); mutar(f); return armarVista(f, AHORA); };
/** Un evento de sesión nuevo, encima de todos. @param {string} texto */
const nuevoEvento = (texto) => (/** @type {any} */ f) => { f.eventos.unshift({ ...f.eventos[0], hora: '10:21', texto }); };
const marcas = (/** @type {Map<string, any>} */ els) => els.get('filas').hijos.map((/** @type {any} */ li) => ['entra-a', 'entra-b'].filter((c) => li.clases.has(c)).join(''));

test('flujo: la primera carga no anima las filas; un evento nuevo entra con su marca y las demás filas no', () => {
  const { doc, elementos } = crearDocFalso();
  pintarVista(doc, vista());
  assert.ok(marcas(elementos).every((m) => m === ''), 'la carga inicial no anima las 8 filas');
  pintarVista(doc, vista(nuevoEvento('Read · lee otro archivo de ejemplo')));
  const m = marcas(elementos);
  assert.equal(m.length, 9);
  assert.equal(m[0], 'entra-a', 'la fila nueva, arriba, entra');
  assert.ok(m.slice(1).every((x) => x === ''), 'las que ya estaban no se vuelven a animar aunque bajen un lugar');
});

test('flujo: el repintado sin eventos nuevos no marca nada y el siguiente evento nuevo alterna la clase para repetir la animación', () => {
  const { doc, elementos } = crearDocFalso();
  pintarVista(doc, vista());
  pintarVista(doc, vista(nuevoEvento('Read · uno')));
  pintarVista(doc, vista(nuevoEvento('Read · uno')));
  assert.ok(marcas(elementos).slice(1).every((x) => x === ''));
  pintarVista(doc, vista((f) => { nuevoEvento('Read · uno')(f); f.eventos.unshift({ ...f.eventos[0], hora: '10:22', texto: 'Read · dos' }); }));
  assert.equal(marcas(elementos)[0], 'entra-b', 'alterna: una fila reutilizada vuelve a animar');
  assert.equal(marcas(elementos)[1], '', 'la que ya estaba, no');
});

test('flujo: tras un error de lectura la siguiente carga vuelve a ser «primera» (no anima todo)', () => {
  const { doc, elementos } = crearDocFalso();
  pintarVista(doc, vista());
  pintarSinFoto(doc, 'error');
  pintarVista(doc, vista());
  assert.ok(marcas(elementos).every((m) => m === ''));
});
