// @ts-check
/**
 * Ayudas de pintado compartidas (FORMA §1: cada texto con `textContent`, nunca HTML armado con datos).
 * Solo se escribe `textContent` y se cambian clases de una lista cerrada; los colores salen de las clases `c-*`
 * y jamás de estilos escritos desde el código.
 */
import { CLASES_COLOR } from './textos.mjs';
import { CLASES_TOKENS } from './tokens-clases.mjs';

export const ESTADOS_PAGINA = Object.freeze(['estado-cargando', 'estado-error', 'estado-viva', 'estado-vieja']);

/** Clases que el código puede poner: lista cerrada. */
export const CLASES_ADMITIDAS = new Set([
  ...CLASES_COLOR, ...ESTADOS_PAGINA, 'oculto', 'parpadea',
  'fila-consola', 'fila-boton', 'hora', 'etiqueta-ev', 'frase', 'texto-ev', 'detalle', 'item', 'item-cabecera', 'item-texto', 'en-produccion',
  // grafo
  'caja', 'ancho', 'medio', 'rama', 'dev', 'lat', 'dec', 'int', 'compartido', 'activa', 'borde', 'toque', 'brillo', 'icono',
  'rotulo', 'nombre', 'estado', 'accion', 'linea', 'punteada', 'nivel-1', 'nivel-2', 'nivel-3', 'foco', 'zona', 'toque-linea', 'viva', 'punto-msg',
  // panel
  'abierta', 'panel-cab', 'panel-cerrar', 'panel-estado', 'panel-ev', 'panel-sub', 'panel-pre', 'panel-fila', 'panel-k', 'panel-v',
  // tokens, plegables y entrada del flujo
  ...CLASES_TOKENS,
]);

/**
 * @param {any} doc
 * @param {string} id
 * @returns {any}
 */
export function elemento(doc, id) {
  const el = doc.getElementById(id);
  if (el === null || el === undefined) throw new Error(`falta el elemento #${id}`);
  return el;
}

/**
 * @param {unknown} clase
 * @returns {string}
 */
export function claseAdmitida(clase) {
  if (typeof clase !== 'string' || !CLASES_ADMITIDAS.has(clase)) throw new TypeError('clase fuera de la lista cerrada');
  return clase;
}

/**
 * Deja como único color el de la clase indicada (o ninguno). Solo admite las clases `c-*`.
 * @param {any} el
 * @param {string | null} color
 */
export function colorear(el, color) {
  if (color !== null && !CLASES_COLOR.includes(color)) throw new TypeError('color fuera de la lista cerrada');
  const actual = CLASES_COLOR.find((c) => el.classList.contains(c)) ?? null;
  if (actual === color) return;
  el.classList.remove(...CLASES_COLOR);
  if (color !== null) el.classList.add(color);
}

/**
 * Pone o quita una clase de la lista cerrada, y solo toca la lista si hace falta.
 * @param {any} el
 * @param {string} clase
 * @param {boolean} activa
 */
export function fijarClase(el, clase, activa) {
  const admitida = claseAdmitida(clase);
  if (el.classList.contains(admitida) === activa) return;
  el.classList.toggle(admitida, activa);
}

/**
 * Escribe el texto (solo `textContent`) y su color. El texto se escribe solo si cambió:
 * así las regiones `role="status"` no repiten el aviso en cada lectura.
 * @param {any} el
 * @param {string} texto
 * @param {string | null} [color]
 * @returns {boolean} true si el texto cambió
 */
export function poner(el, texto, color = null) {
  colorear(el, color);
  if (el.textContent === texto) return false;
  el.textContent = texto;
  return true;
}

/**
 * Escribe un atributo solo si cambió.
 * @param {any} el
 * @param {string} nombre
 * @param {string} valor
 */
export function atributo(el, nombre, valor) {
  if (el.getAttribute(nombre) !== valor) el.setAttribute(nombre, valor);
}

/** Quita el atributo si lo tiene. @param {any} el @param {string} nombre */
export function sinAtributo(el, nombre) {
  if (el.getAttribute(nombre) !== null) el.removeAttribute(nombre);
}

/**
 * Elemento nuevo con clases de la lista cerrada y atributos.
 * @param {any} doc
 * @param {string} etiqueta
 * @param {string[]} [clases]
 * @param {Record<string, string>} [atributos]
 * @param {string} [ns] espacio de nombres (SVG)
 */
export function crear(doc, etiqueta, clases = [], atributos = {}, ns) {
  const el = ns === undefined ? doc.createElement(etiqueta) : doc.createElementNS(ns, etiqueta);
  for (const c of clases) el.classList.add(claseAdmitida(c));
  for (const [k, v] of Object.entries(atributos)) el.setAttribute(k, v);
  return el;
}

/** Quita todos los hijos. @param {any} el */
export function vaciar(el) {
  while (el.lastElementChild) el.removeChild(el.lastElementChild);
}
