// @ts-check
/**
 * (a) «Mensajes entre sesiones» y «Bandeja abierta» son plegables: cerrados por defecto, con el conteo visible en el botón,
 * `aria-expanded`/`aria-controls` y apertura con el botón (Enter y Espacio llegan como clic en un <button> nativo).
 * Se prueban con el documento falso de index.html (sus ids salen del HTML real).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pintarVista, pintarSinFoto } from '../../sitio/app/pintar.mjs';
import { instalarPlegables } from '../../sitio/app/plegable.mjs';
import { armarVista } from '../../sitio/app/vista.mjs';
import { crearDocFalso } from './doc-falso.mjs';

const HTML = readFileSync(new URL('../../sitio/index.html', import.meta.url), 'utf8');
const AHORA = Date.UTC(2026, 11, 17, 15, 22, 0);
const fotoBase = () => JSON.parse(readFileSync(new URL('./foto-pagina.ficticio.json', import.meta.url), 'utf8'));
const vista = (/** @type {(f: any) => void} */ mutar = () => {}) => { const f = fotoBase(); mutar(f); return armarVista(f, AHORA); };
const PLEGABLES = [['mensajes', 'mensajes-boton', 'mensajes-cuerpo', 'mensajes-conteo'], ['bandeja', 'bandeja-boton', 'bandeja-cuerpo', 'bandeja-conteo']];

test('plegables: nacen cerrados en el HTML, con un botón nativo que apunta (aria-controls) a su cuerpo y conteo propio', () => {
  for (const [seccion, boton, cuerpo, conteo] of PLEGABLES) {
    assert.match(HTML, new RegExp(`<button type="button" class="pl-boton" id="${boton}" aria-expanded="false" aria-controls="${cuerpo}">`), boton);
    assert.match(HTML, new RegExp(`<div class="pl-cuerpo" id="${cuerpo}">`), cuerpo);
    assert.match(HTML, new RegExp(`id="${conteo}"`), conteo);
    assert.match(HTML, new RegExp(`<section class="panel lista plegable oculto" id="${seccion}"`), seccion);
  }
  assert.equal(/<(?:section|div)[^>]*\bclass="[^"]*\babierto\b/.test(HTML), false, 'ninguno nace abierto');
});

test('plegables cerrados por defecto: al pintar la foto cada botón muestra el conteo, sigue con aria-expanded=false y el panel sin la clase abierto', () => {
  const { doc, elementos } = crearDocFalso();
  instalarPlegables(doc);
  const v = vista();
  pintarVista(doc, v);
  assert.equal(v.mensajes.length > 0 && v.bandeja.length > 0, true, 'el fixture trae de las dos');
  assert.equal(elementos.get('mensajes-conteo').textContent, String(v.mensajes.length));
  assert.equal(elementos.get('bandeja-conteo').textContent, String(v.bandeja.length));
  for (const [seccion, boton] of PLEGABLES) {
    assert.equal(elementos.get(boton).getAttribute('aria-expanded'), 'false', boton);
    assert.equal(elementos.get(seccion).clases.has('abierto'), false, seccion);
  }
});

test('plegables: el clic alterna aria-expanded y la clase abierto, cada uno por su cuenta', () => {
  const { doc, elementos } = crearDocFalso();
  instalarPlegables(doc);
  pintarVista(doc, vista());
  const [m, b] = [elementos.get('mensajes-boton'), elementos.get('bandeja-boton')];
  m.disparar('click');
  assert.equal(m.getAttribute('aria-expanded'), 'true');
  assert.equal(elementos.get('mensajes').clases.has('abierto'), true);
  assert.equal(b.getAttribute('aria-expanded'), 'false', 'el otro sigue cerrado');
  assert.equal(elementos.get('bandeja').clases.has('abierto'), false);
  m.disparar('click');
  assert.equal(m.getAttribute('aria-expanded'), 'false');
  assert.equal(elementos.get('mensajes').clases.has('abierto'), false);
});

test('plegables: un repintado de la foto no los cierra ni los abre (el estado es del lector, no del dato)', () => {
  const { doc, elementos } = crearDocFalso();
  instalarPlegables(doc);
  pintarVista(doc, vista());
  elementos.get('bandeja-boton').disparar('click');
  pintarVista(doc, vista((f) => { f.cabecera.bandeja_abiertos = 4; }));
  assert.equal(elementos.get('bandeja-boton').getAttribute('aria-expanded'), 'true');
  assert.equal(elementos.get('mensajes-boton').getAttribute('aria-expanded'), 'false');
});

test('conteo: si llega un ítem con el panel cerrado el conteo salta (dos clases alternas para repetir); abierto, en la primera carga o al bajar no salta', () => {
  const { doc, elementos } = crearDocFalso();
  instalarPlegables(doc);
  const conteo = elementos.get('bandeja-conteo');
  const sinMensajes = (/** @type {number} */ n) => vista((f) => { f.bandeja = f.bandeja.slice(0, 1).concat(Array.from({ length: n - 1 }, (_, i) => ({ ...f.bandeja[0], titulo: `Ítem inventado ${i}` }))); f.cabecera.bandeja_abiertos = n; });
  pintarSinFoto(doc, 'cargando');
  pintarVista(doc, sinMensajes(2));
  assert.deepEqual([...conteo.clases], [], 'la primera carga no salta');
  pintarVista(doc, sinMensajes(3));
  assert.deepEqual([...conteo.clases], ['salta-a']);
  assert.equal(conteo.textContent, '3');
  pintarVista(doc, sinMensajes(4));
  assert.deepEqual([...conteo.clases], ['salta-b'], 'alterna para que el navegador repita la animación');
  pintarVista(doc, sinMensajes(2));
  assert.deepEqual([...conteo.clases], ['salta-b'], 'bajar no salta (la clase anterior solo queda)');
  elementos.get('bandeja-boton').disparar('click');
  pintarVista(doc, sinMensajes(5));
  assert.equal(conteo.textContent, '5');
  assert.equal(conteo.clases.has('salta-a'), false, 'abierto: el contenido está a la vista, no salta');
});

test('conteo: sin foto (cargando o error) el conteo queda vacío, no un 0 inventado', () => {
  const { doc, elementos } = crearDocFalso();
  instalarPlegables(doc);
  pintarVista(doc, vista());
  pintarSinFoto(doc, 'error');
  assert.equal(elementos.get('mensajes-conteo').textContent, '');
  assert.equal(elementos.get('bandeja-conteo').textContent, '');
});

test('plegables (a11y): las secciones #mensajes y #bandeja no son una parada de Tab (solo su botón); #lateral recibe el foco por código (tabindex -1)', () => {
  for (const [seccion] of PLEGABLES) {
    const etiqueta = new RegExp(`<section\\b[^>]*\\bid="${seccion}"[^>]*>`).exec(HTML)?.[0] ?? '';
    assert.notEqual(etiqueta, '', seccion);
    assert.equal(/\btabindex=/.test(etiqueta), false, `${seccion} no debe llevar tabindex: duplica la parada de Tab de su botón`);
  }
  assert.match(HTML, /<div class="lateral" id="lateral" tabindex="-1">/);
});

test('plegables (foco): si el conteo baja a 0 con el foco en el botón, el foco pasa a #lateral antes de ocultar la sección', () => {
  for (const seccion of ['mensajes', 'bandeja']) {
    const { doc, elementos } = crearDocFalso();
    instalarPlegables(doc);
    pintarVista(doc, vista());
    elementos.get(`${seccion}-boton`).disparar('click');
    doc.activeElement = elementos.get(`${seccion}-boton`);
    const lateral = elementos.get('lateral');
    pintarVista(doc, { ...vista(), [seccion]: [] });
    assert.equal(elementos.get(seccion).clases.has('oculto'), true, `${seccion} se oculta`);
    assert.equal(lateral.enfocado, 1, `${seccion}: el foco se devuelve a #lateral`);
  }
});

test('plegables (foco): no se mueve el foco si estaba en otra sección que sigue visible ni si no estaba en un botón', () => {
  const { doc, elementos } = crearDocFalso();
  instalarPlegables(doc);
  pintarVista(doc, vista());
  const lateral = elementos.get('lateral');
  doc.activeElement = elementos.get('mensajes-boton');
  pintarVista(doc, { ...vista(), bandeja: [] });
  assert.equal(lateral.enfocado, undefined, 'el foco estaba en otra sección que sigue visible');
  doc.activeElement = null;
  pintarVista(doc, { ...vista(), mensajes: [] });
  assert.equal(lateral.enfocado, undefined, 'sin foco en el botón no se roba el foco');
});
