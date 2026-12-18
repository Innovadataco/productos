// @ts-check
/**
 * Vista de la barra de tableros. Arma el DOM con createElement y createElementNS (todo texto con
 * `textContent`, nunca HTML armado) y pinta el estado «En vivo». Las clases salen de una lista cerrada.
 */
import { TABLEROS } from './tableros.mjs';
import { TEXTO_SIN_DATOS } from './barra-nav-modelo.mjs';

const NS_SVG = 'http://www.w3.org/2000/svg';

/** Clases que la barra puede poner (todas con prefijo bn-, para no chocar con .barra ni .punto de la consola). */
export const CLASES_BN = Object.freeze([
  'bn', 'bn-logo', 'bn-lista', 'bn-item', 'bn-enlace', 'bn-texto', 'bn-tecla', 'bn-vivo', 'bn-punto', 'bn-vivo-texto', 'bn-sin-datos',
]);

/**
 * @param {any} doc
 * @param {string} etiqueta
 * @param {{id?: string, clase?: string, atributos?: Record<string, string>, texto?: string}} [opciones]
 * @returns {any}
 */
function crear(doc, etiqueta, { id, clase, atributos = {}, texto } = {}) {
  const el = doc.createElement(etiqueta);
  ponerAtributos(el, { ...(id === undefined ? {} : { id }), ...(clase === undefined ? {} : { class: clase }), ...atributos });
  if (texto !== undefined) el.textContent = texto;
  return el;
}

/** @param {any} el @param {Record<string, string>} atributos */
function ponerAtributos(el, atributos) {
  for (const [nombre, valor] of Object.entries(atributos)) {
    if (nombre === 'class' && !valor.split(' ').every((c) => CLASES_BN.includes(c))) throw new TypeError('clase fuera de la lista cerrada');
    el.setAttribute(nombre, valor);
  }
}

/** Logo: circulo, punto central y cruz; decorativo (el enlace lleva el nombre). @param {any} doc */
function crearLogo(doc) {
  const svg = doc.createElementNS(NS_SVG, 'svg');
  ponerAtributos(svg, { viewBox: '0 0 32 32', 'aria-hidden': 'true', focusable: 'false' });
  /** @param {string} etiqueta @param {Record<string, string>} atributos */
  const forma = (etiqueta, atributos) => {
    const f = doc.createElementNS(NS_SVG, etiqueta);
    ponerAtributos(f, atributos);
    svg.appendChild(f);
  };
  forma('circle', { cx: '16', cy: '16', r: '13', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' });
  forma('circle', { cx: '16', cy: '16', r: '2.5', fill: 'currentColor' });
  forma('path', { d: 'M16 5v6M16 21v6M5 16h6M21 16h6', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round' });
  return svg;
}

/**
 * @param {any} doc
 * @param {import('./tableros.mjs').Tablero} tablero
 * @param {string | null} actual
 */
function crearEnlace(doc, tablero, actual) {
  const enlace = crear(doc, 'a', {
    id: `bn-${tablero.id}`, clase: 'bn-enlace',
    atributos: { href: tablero.href, 'aria-keyshortcuts': tablero.tecla, ...(tablero.id === actual ? { 'aria-current': 'page' } : {}) },
  });
  enlace.appendChild(crear(doc, 'span', { clase: 'bn-texto', texto: tablero.texto }));
  enlace.appendChild(crear(doc, 'span', { clase: 'bn-tecla', atributos: { 'aria-hidden': 'true' }, texto: tablero.tecla }));
  return enlace;
}

/**
 * @param {any} doc
 * @param {'inicio' | 'operacion' | 'mapa' | null} paginaActual
 * @returns {{barra: any, logo: any, enlaces: Record<string, any>, vivo: any, vivoTexto: any}}
 */
export function construirBarra(doc, paginaActual) {
  const barra = crear(doc, 'nav', { id: 'bn', clase: 'bn', atributos: { 'aria-label': 'Tableros' } });
  const logo = crear(doc, 'a', { id: 'bn-logo', clase: 'bn-logo', atributos: { href: TABLEROS[0].href, 'aria-label': 'Ir al inicio' } });
  logo.appendChild(crearLogo(doc));
  barra.appendChild(logo);
  const lista = crear(doc, 'ul', { clase: 'bn-lista' });
  /** @type {Record<string, any>} */
  const enlaces = {};
  for (const tablero of TABLEROS) {
    enlaces[tablero.id] = crearEnlace(doc, tablero, paginaActual);
    const item = crear(doc, 'li', { clase: 'bn-item' });
    item.appendChild(enlaces[tablero.id]);
    lista.appendChild(item);
  }
  barra.appendChild(lista);
  const vivo = crear(doc, 'span', { id: 'bn-vivo', clase: 'bn-vivo' });
  vivo.appendChild(crear(doc, 'span', { clase: 'bn-punto', atributos: { 'aria-hidden': 'true' } }));
  const vivoTexto = crear(doc, 'span', { clase: 'bn-vivo-texto' });
  vivo.appendChild(vivoTexto);
  barra.appendChild(vivo);
  return { barra, logo, enlaces, vivo, vivoTexto };
}

/**
 * @param {{vivo: any, vivoTexto: any}} refs
 * @param {{texto: string}} estado
 */
export function pintarVivo({ vivo, vivoTexto }, { texto }) {
  vivoTexto.textContent = texto;
  vivo.setAttribute('class', texto === TEXTO_SIN_DATOS ? 'bn-vivo bn-sin-datos' : 'bn-vivo');
}

/**
 * Si el fondo de la pagina queda `inert` (panel abierto), tambien los destinos dados (la barra y el enlace «Saltar al
 * contenido»): el foco no puede escapar del panel. Un solo punto para todos; un destino ausente se ignora.
 * @param {any} fondo
 * @param {...any} destinos
 */
export function reflejarInert(fondo, ...destinos) {
  const inerte = fondo?.getAttribute?.('inert') != null;
  for (const destino of destinos) {
    if (typeof destino?.setAttribute !== 'function') continue;
    if (inerte) destino.setAttribute('inert', '');
    else destino.removeAttribute('inert');
  }
}
