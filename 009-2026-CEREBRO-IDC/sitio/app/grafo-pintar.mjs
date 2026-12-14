// @ts-check
/**
 * Pintado del grafo (FORMA §9b): escribe el contenido del modelo (`grafo-modelo.mjs`) sobre el SVG dibujado
 * por `grafo-dibujo.mjs`, enciende cajas y líneas, abre los paneles y anima los mensajes nuevos de cada lectura.
 * Todo texto con `textContent`. Solo se escribe lo que cambió (el repintado del segundo a segundo es barato).
 */
import { CAJA_POR_ID, LINEA_POR_ID, LIENZO } from './grafo-tabla.mjs';
import { dibujarGrafo } from './grafo-dibujo.mjs';
import { eventosNuevos, deParaDe, MAX_LOTE } from './grafo-eventos.mjs';
import { animarLote } from './grafo-animar.mjs';
import { recortar, partir } from './grafo-texto.mjs';
import { abrirPanel, contenidoCaja, contenidoLinea } from './panel.mjs';
import { elemento, poner, fijarClase, atributo, sinAtributo } from './dom.mjs';

/** Zona táctil mínima de cajas y líneas, en píxeles de pantalla. */
const TOQUE_MIN_PX = 44;
const TOQUE_LINEA_MAX = 80;
const NIVELES = Object.freeze(['nivel-1', 'nivel-2', 'nivel-3']);
const NIVEL_CLASE = Object.freeze({ l1: 'nivel-1', l2: 'nivel-2', l3: 'nivel-3' });

/** @typedef {{dibujo: ReturnType<typeof dibujarGrafo>, vistos: Map<string, number> | null, vistosDecide: Map<string, number> | null, modelo: any, claves: Map<string, string>}} Estado */
/** @type {WeakMap<object, Estado>} */
const ESTADOS = new WeakMap();

/**
 * Mide un texto SVG con la medida real del navegador; null si no hay (pruebas sin navegador).
 * @param {any} el
 */
const medidor = (el) => (typeof el.getComputedTextLength === 'function' ? () => el.getComputedTextLength() : null);

/** Línea 2 de una caja ancha o media: «estado · línea 2», recortando la línea 2. @param {any} r @param {string} linea2 */
function ajustarEnLinea(r, linea2) {
  const completo = ` · ${linea2}`;
  const medir = medidor(r.accion);
  r.cola.textContent = completo;
  if (medir !== null) r.cola.textContent = recortar(completo, r.maxW, (/** @type {string} */ s) => { r.cola.textContent = s; return medir(); });
}

/** Línea 2 de la rama, los desarrollos y las cajas laterales: hasta dos renglones. @param {any} r @param {string} linea2 */
function ajustarLateral(r, linea2) {
  const medir = medidor(r.accion);
  if (medir === null) { r.primera.textContent = linea2; r.accion2.textContent = ''; return; }
  const ancho = (/** @type {string} */ s) => { r.primera.textContent = s; r.accion2.textContent = ''; return medir(); };
  const [a, b = ''] = partir(linea2, r.maxW, ancho, r.lineas);
  r.primera.textContent = a;
  r.accion2.textContent = b;
}

/** @type {Readonly<Record<string, (r: any, linea2: string) => void>>} */
const AJUSTE = Object.freeze({ ancho: ajustarEnLinea, medio: ajustarEnLinea, rama: ajustarLateral, dev: ajustarLateral, lat: ajustarLateral });

/** @param {Estado} est @param {any} caja @param {boolean} forzar */
function pintarCaja(est, caja, forzar) {
  const r = /** @type {any} */ (est.dibujo.cajas.get(caja.id));
  poner(r.nombre, caja.titulo);
  poner(r.estado, caja.estado.texto, caja.estado.color);
  const clave = `${caja.corta}|${caja.estado.texto}|${caja.titulo}`;
  if (forzar || est.claves.get(caja.id) !== clave) {
    est.claves.set(caja.id, clave);
    AJUSTE[/** @type {any} */ (CAJA_POR_ID.get(caja.id)).tipo](r, caja.corta);
  }
  fijarClase(r.g, 'activa', caja.activa);
  sinAtributo(r.g, 'aria-hidden');
  atributo(r.g, 'tabindex', '0');
  atributo(r.g, 'aria-label', caja.aria);
}

/** @param {{trazo: any, zona: any, toque: any}} l @param {any | undefined} viva */
function pintarLinea(l, viva) {
  const nivel = viva === undefined ? null : NIVEL_CLASE[/** @type {keyof typeof NIVEL_CLASE} */ (viva.nivel)];
  for (const n of NIVELES) fijarClase(l.trazo, n, n === nivel);
  fijarClase(l.zona, 'viva', viva !== undefined);
  fijarClase(l.toque, 'viva', viva !== undefined);
  if (viva === undefined) {
    for (const a of ['tabindex', 'role', 'aria-label']) sinAtributo(l.zona, a);
    atributo(l.zona, 'aria-hidden', 'true');
    return;
  }
  sinAtributo(l.zona, 'aria-hidden');
  atributo(l.zona, 'tabindex', '0');
  atributo(l.zona, 'role', 'button');
  atributo(l.zona, 'aria-label', viva.aria);
}

/** Zonas táctiles de 44 px reales: dependen del ancho del SVG en pantalla. @param {Estado} est */
function ajustarToques(est) {
  const raiz = est.dibujo.raiz;
  const ancho = typeof raiz.getBoundingClientRect === 'function' ? raiz.getBoundingClientRect().width : 0;
  if (!(ancho > 0)) return;
  const minU = TOQUE_MIN_PX / (ancho / LIENZO.ancho);
  for (const [id, r] of est.dibujo.cajas) {
    const c = /** @type {any} */ (CAJA_POR_ID.get(id));
    const w = Math.max(c.w, minU);
    const h = Math.max(c.h, minU);
    for (const [k, v] of Object.entries({ x: c.x - (w - c.w) / 2, y: c.y - (h - c.h) / 2, width: w, height: h })) atributo(r.toque, k, String(v));
  }
  for (const l of est.dibujo.lineas.values()) atributo(l.toque, 'stroke-width', String(Math.min(TOQUE_LINEA_MAX, minU)));
}

/** @param {any} doc @param {Estado} est @param {string} id */
function abrirCaja(doc, est, id) {
  const caja = est.modelo?.cajas.find((/** @type {any} */ c) => c.id === id);
  if (caja === undefined) return;
  abrirPanel(doc, { titulo: caja.panel.titulo, construir: contenidoCaja(caja.panel) }, est.dibujo.cajas.get(id)?.g);
}

/** @param {any} doc @param {Estado} est @param {string} id */
function abrirLinea(doc, est, id) {
  const linea = est.modelo?.lineas.find((/** @type {any} */ l) => l.id === id);
  if (linea === undefined) return;
  abrirPanel(doc, { titulo: linea.panel.titulo, construir: contenidoLinea(linea.panel) }, est.dibujo.lineas.get(id)?.zona,
    est.dibujo.cajas.get(/** @type {any} */ (LINEA_POR_ID.get(id)).a)?.g);
}

/** Enter y espacio activan igual que el clic. @param {() => void} abrir */
const teclado = (abrir) => (/** @type {{key?: string, preventDefault?: () => void}} */ e) => {
  if (e?.key === 'Enter' || e?.key === ' ') { e.preventDefault?.(); abrir(); }
};

/** Enlaza una sola vez los clics, el teclado y el foco de cajas y líneas. @param {any} doc @param {Estado} est */
function enlazar(doc, est) {
  for (const [id, r] of est.dibujo.cajas) {
    r.g.addEventListener('click', () => abrirCaja(doc, est, id));
    r.g.addEventListener('keydown', teclado(() => abrirCaja(doc, est, id)));
  }
  for (const [id, l] of est.dibujo.lineas) {
    l.toque.addEventListener('click', () => abrirLinea(doc, est, id));
    // Un lector de pantalla activa la zona (aria-hidden el toque) con «click»: solo si la línea está viva.
    l.zona.addEventListener('click', () => { if (l.zona.classList.contains('viva')) abrirLinea(doc, est, id); });
    l.zona.addEventListener('keydown', teclado(() => abrirLinea(doc, est, id)));
    l.zona.addEventListener('focus', () => fijarClase(l.trazo, 'foco', true));
    l.zona.addEventListener('blur', () => fijarClase(l.trazo, 'foco', false));
  }
}

/** @param {any} doc @returns {Estado} */
function estadoDe(doc) {
  const hecho = ESTADOS.get(doc);
  if (hecho !== undefined) return hecho;
  const est = { dibujo: dibujarGrafo(doc), vistos: null, vistosDecide: null, modelo: null, claves: new Map() };
  enlazar(doc, est);
  ESTADOS.set(doc, est);
  return est;
}

/** Dibuja el grafo y enlaza sus eventos (una sola vez por documento). @param {any} doc */
export function iniciarGrafo(doc) {
  estadoDe(doc);
}

/**
 * Vuelve a medir y recortar los textos y las zonas táctiles (cambió el ancho o llegaron las fuentes).
 * @param {any} doc
 */
export function reajustarGrafo(doc) {
  const est = estadoDe(doc);
  ajustarToques(est);
  if (est.modelo !== null) for (const c of est.modelo.cajas) pintarCaja(est, c, true);
}

/** Cuántos mensajes nuevos nombra la región viva de una lectura. */
const MAX_ANUNCIADOS = 3;
const reducirPorOmision = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
const rafPorOmision = () => (typeof globalThis.requestAnimationFrame === 'function' ? globalThis.requestAnimationFrame.bind(globalThis) : undefined);

/** Lo que anuncia la región viva: «De → Para» de hasta 3 mensajes y «y N más». @param {ReadonlyArray<any>} nuevos */
function anuncio(nuevos) {
  const dichos = nuevos.slice(0, MAX_ANUNCIADOS).map(deParaDe).join('; ');
  const resto = nuevos.length - MAX_ANUNCIADOS;
  return `Mensaje nuevo: ${dichos}${resto > 0 ? `; y ${resto} más` : ''}`;
}

/**
 * Anuncia (aria-live) y anima los mensajes nuevos de esta lectura; la primera lectura no anima nada.
 * @param {any} doc @param {Estado} est @param {any} grafo
 * @param {{vieja?: boolean, reducir?: boolean, raf?: any, camino?: (id: string) => any}} o
 */
function avisarNuevos(doc, est, grafo, o) {
  const { nuevos: delFlujo, vistos } = eventosNuevos(est.vistos, grafo.flujo);
  const decide = eventosNuevos(est.vistosDecide, grafo.decide ?? []);
  est.vistos = vistos;
  est.vistosDecide = decide.vistos;
  const nuevos = [...delFlujo, ...decide.nuevos].slice(-MAX_LOTE);
  if (o.vieja === true || nuevos.length === 0) return;
  poner(elemento(doc, 'vivo'), anuncio(nuevos));
  animarLote({
    doc, svg: est.dibujo.raiz, lote: nuevos, reducir: o.reducir ?? reducirPorOmision(), raf: o.raf ?? rafPorOmision(),
    camino: o.camino ?? ((id) => est.dibujo.lineas.get(id)?.trazo ?? null),
  });
}

/**
 * Pinta el modelo del grafo.
 * @param {any} doc
 * @param {{cajas: any[], lineas: any[], flujo: any}} grafo
 * @param {{vieja?: boolean, reducir?: boolean, raf?: any, camino?: (id: string) => any}} [opciones]
 */
export function pintarGrafo(doc, grafo, opciones = {}) {
  const est = estadoDe(doc);
  est.modelo = grafo;
  for (const c of grafo.cajas) pintarCaja(est, c, false);
  const vivas = new Map(grafo.lineas.map((/** @type {any} */ l) => [l.id, l]));
  for (const [id, l] of est.dibujo.lineas) pintarLinea(l, vivas.get(id));
  ajustarToques(est);
  avisarNuevos(doc, est, grafo, opciones);
}

/** Vacía el grafo (sin foto): ninguna caja encendida, ninguna línea y ningún panel con datos. @param {any} doc */
export function vaciarGrafo(doc) {
  const est = estadoDe(doc);
  est.modelo = null;
  est.claves.clear();
  for (const r of est.dibujo.cajas.values()) {
    const textos = [r.nombre, r.estado, r.cola, r.accion2, r.primera, ...(r.cola === null && r.accion2 === null ? [r.accion] : [])];
    for (const el of textos) if (el && el.textContent !== '') el.textContent = '';
    fijarClase(r.g, 'activa', false);
    sinAtributo(r.g, 'aria-label');
    atributo(r.g, 'aria-hidden', 'true');
    atributo(r.g, 'tabindex', '-1');
  }
  for (const l of est.dibujo.lineas.values()) pintarLinea(l, undefined);
}
