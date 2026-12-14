// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearDocFalso } from './doc-falso.mjs';
import { dibujarGrafo } from '../../sitio/app/grafo-dibujo.mjs';
import { pintarGrafo } from '../../sitio/app/grafo-pintar.mjs';
import { armarGrafo } from '../../sitio/app/grafo-modelo.mjs';
import { flujoDecide } from '../../sitio/app/grafo-decide.mjs';
import { itemsDe } from '../../sitio/app/grafo-bandeja.mjs';
import { eventosNuevos } from '../../sitio/app/grafo-eventos.mjs';
import { leerGenerada } from '../../sitio/app/hora.mjs';
import { fotoGrafo, AHORA_MS } from './foto-grafo.mjs';

const item = (/** @type {Record<string, any>} */ p) => ({ de: 'lider', para: 'ceo_idc', fecha: '17-12 10:21', titulo: 'Plan de respaldo · DECIDE DIRECCION', cuerpo: '', ...p });
const GENERADA_MS = Date.UTC(2026, 11, 17, 15, 20);

/** @param {Record<string, any>[]} bandeja */
const flujo = (bandeja) => flujoDecide(itemsDe(bandeja, GENERADA_MS, AHORA_MS), GENERADA_MS);

test('flujoDecide: solo los ítems con la marca, con la ruta de su remitente hacia MISIÓN y color violeta', () => {
  const f = flujo([item({}), item({ titulo: 'Sin marca', fecha: '17-12 10:22' }), item({ de: 'ceo_idc', titulo: 'Otro · DECIDE PROVEEDOR', fecha: '17-12 10:00' })]);
  assert.equal(f.length, 2);
  const lider = f.find((e) => e.de === 'lider');
  assert.deepEqual(lider?.ruta?.nodos, ['lider', 'ceo_idc', 'mision']);
  assert.equal(lider?.color, 'dec');
  assert.equal(lider?.para, 'mision');
  assert.match(lider?.titulo ?? '', /^Líder de Fábrica → Misión · Esperan a Dirección · .*Plan de respaldo/);
  assert.deepEqual(f.find((e) => e.de === 'ceo_idc')?.ruta?.nodos, ['ceo_idc', 'mision']);
});

test('flujoDecide: si «de» es null, sale desde ODIN · BANDEJA hacia MISIÓN', () => {
  const [e] = flujo([item({ de: null })]);
  assert.equal(e.de, 'bandeja');
  assert.equal(e.ruta?.nodos[0], 'bandeja');
  assert.equal(e.ruta?.nodos.at(-1), 'mision');
  assert.ok(!e.ruta?.nodos.some((n) => ['auditoria', 'parte_diario', 'telegram', 'google_mcp', 'vps', 'cloudflare'].includes(n)), 'ninguna integración sirve de paso');
});

test('flujoDecide: se identifica por fecha y remitente, no por la posición en la bandeja', () => {
  const a = item({});
  const b = item({ titulo: 'Segundo · DECIDE OTRA', fecha: '17-12 10:05' });
  const antes = eventosNuevos(null, flujo([a, b]));
  const barajado = eventosNuevos(antes.vistos, flujo([b, a]));
  assert.deepEqual(barajado.nuevos, [], 'el mismo contenido en otro orden no es nuevo');
  const otraFecha = eventosNuevos(antes.vistos, flujo([item({ fecha: '17-12 10:30' }), b]));
  assert.equal(otraFecha.nuevos.length, 1, 'mismo contenido con otra fecha sí es nuevo');
});

/** Entorno de pintado con raf manual. */
function entorno() {
  const base = crearDocFalso();
  dibujarGrafo(base.doc);
  const trazo = { getTotalLength: () => 40, getPointAtLength: (/** @type {number} */ d) => ({ x: d, y: 0 }) };
  const opciones = { reducir: false, raf: () => {}, camino: () => trazo };
  const puntos = () => base.creados.filter((e) => /** @type {any} */ (e).etiqueta === 'circle');
  return { ...base, opciones, puntos };
}
/** @param {(f: Record<string, any>) => void} [cambio] */
function modelo(cambio) {
  const foto = fotoGrafo(cambio);
  return armarGrafo({ foto, ahoraMs: AHORA_MS, generadaMs: /** @type {any} */ (leerGenerada(foto.generada)).epocaMs });
}

test('pintar: un ítem NUEVO con la marca anima un punto violeta; en la primera lectura, al cargar o recargar, nada', () => {
  const e = entorno();
  pintarGrafo(e.doc, modelo(), e.opciones);
  assert.equal(e.puntos().length, 0, 'primera lectura');
  pintarGrafo(e.doc, modelo((f) => { f.bandeja.unshift(item({})); }), e.opciones);
  assert.equal(e.puntos().length, 1);
  assert.ok(e.puntos()[0].clases.has('dec'), 'violeta');
  assert.ok(e.puntos()[0].clases.has('punto-msg'));
});

test('pintar: un ítem ya visto no anima, aunque se repinte o cambie de posición', () => {
  const e = entorno();
  pintarGrafo(e.doc, modelo((f) => { f.bandeja.unshift(item({})); }), e.opciones);
  pintarGrafo(e.doc, modelo((f) => { f.bandeja.unshift(item({})); }), e.opciones);
  pintarGrafo(e.doc, modelo((f) => { f.bandeja.push(item({})); }), e.opciones);
  assert.equal(e.puntos().length, 0);
});

test('pintar: un ítem nuevo SIN la marca no anima', () => {
  const e = entorno();
  pintarGrafo(e.doc, modelo(), e.opciones);
  pintarGrafo(e.doc, modelo((f) => { f.bandeja.unshift(item({ titulo: 'Algo nuevo, decide después' })); }), e.opciones);
  assert.equal(e.puntos().length, 0);
});

test('pintar: con «de» null el punto sale de ODIN · BANDEJA; con movimiento reducido no hay punto', () => {
  const e = entorno();
  /** @type {any[]} */ const caminos = [];
  const opciones = { ...e.opciones, camino: (/** @type {string} */ id) => { caminos.push(id); return e.opciones.camino(); } };
  pintarGrafo(e.doc, modelo(), opciones);
  pintarGrafo(e.doc, modelo((f) => { f.bandeja.unshift(item({ de: null, titulo: 'Sin remitente · DECIDE DIRECCION' })); }), opciones);
  assert.equal(e.puntos().length, 1);
  assert.ok(caminos.length > 0 && caminos.every((id) => !/auditoria|parte_diario|telegram|google_mcp|vps|cloudflare/.test(id)));
  assert.ok(caminos[0].startsWith('bandeja-') || caminos[0].endsWith('-bandeja'), caminos[0]);
  const r = entorno();
  pintarGrafo(r.doc, modelo(), r.opciones);
  pintarGrafo(r.doc, modelo((f) => { f.bandeja.unshift(item({})); }), { ...r.opciones, reducir: true });
  assert.equal(r.puntos().length, 0);
});

test('pintar: un DESPLIEGUE nuevo anima su punto por GitHub · CI → Dirección → Producción', () => {
  const e = entorno();
  /** @type {string[]} */ const caminos = [];
  const opciones = { ...e.opciones, camino: (/** @type {string} */ id) => { caminos.push(id); return e.opciones.camino(); } };
  const base = (/** @type {Record<string, any>} */ f) => { f.eventos = f.eventos.filter((/** @type {any} */ x) => x.tipo !== 'DESPLIEGUE'); };
  pintarGrafo(e.doc, modelo(base), opciones);
  pintarGrafo(e.doc, modelo((f) => { base(f); f.eventos.unshift({ hora: '10:21', tipo: 'DESPLIEGUE', de: null, para: null, repo: 'cerebro', producto: 'cerebro', cantidad: null, texto: 'aaaaaaaaaaaa · EN PRODUCCIÓN', detalle: null, herramienta: null, objetivo: null, para_nombre: null }); }), opciones);
  assert.equal(e.puntos().length, 1);
  assert.deepEqual(caminos, ['github-direccion', 'direccion-produccion']);
});

// La identidad de un ítem es `fecha` + `de` y, si varios la comparten, su orden de aparición dentro de esa clave.
// Límite declarado: si se edita la fecha de un ítem ya visto, cuenta como nuevo y vuelve a animar.
test('B-2: reordenar la bandeja no vuelve a animar', () => {
  const a = item({});
  const b = item({ titulo: 'Segundo · DECIDE OTRA', fecha: '17-12 10:05', de: 'ceo_idc' });
  const antes = eventosNuevos(null, flujo([a, b]));
  assert.deepEqual(eventosNuevos(antes.vistos, flujo([b, a])).nuevos, []);
});

test('B-2: cambiar el título de un ítem ya visto NO vuelve a animar', () => {
  const antes = eventosNuevos(null, flujo([item({})]));
  const editado = eventosNuevos(antes.vistos, flujo([item({ titulo: 'Plan de respaldo v2 · DECIDE DIRECCION' })]));
  assert.deepEqual(editado.nuevos, []);
});

test('B-2: un ítem nuevo de verdad (otra fecha) sí anima', () => {
  const antes = eventosNuevos(null, flujo([item({})]));
  const nuevo = eventosNuevos(antes.vistos, flujo([item({ fecha: '17-12 11:00', titulo: 'Otro · DECIDE ALCANCE' }), item({})]));
  assert.equal(nuevo.nuevos.length, 1);
});

test('B-2: dos ítems nuevos con la misma fecha y el mismo «de» animan los dos', () => {
  const antes = eventosNuevos(null, flujo([item({ fecha: '17-12 09:00', titulo: 'Previo · DECIDE X' })]));
  const dos = eventosNuevos(antes.vistos, flujo([
    item({ fecha: '17-12 09:00', titulo: 'Previo · DECIDE X' },), item({ titulo: 'Uno · DECIDE A' }), item({ titulo: 'Dos · DECIDE B' }),
  ]));
  assert.equal(dos.nuevos.length, 2);
  assert.equal(new Set(dos.nuevos.map((e) => e.clave)).size, 2, 'claves distintas');
});
