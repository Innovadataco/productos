// @ts-check
/**
 * Panel único (hoja inferior) del grafo: se abre al tocar una caja o una línea encendida. Un solo panel abierto a
 * la vez; Esc lo cierra y devuelve el foco a quien lo abrió. Todo el texto con `textContent`.
 */
import { elemento, fijarClase, vaciar, crear, poner } from './dom.mjs';

/** @type {WeakMap<object, {desde: any}>} */
const ESTADO = new WeakMap();

/**
 * @param {any} doc
 * @returns {boolean} true si hay un panel abierto
 */
export const panelAbierto = (doc) => elemento(doc, 'hoja').classList.contains('abierta');

/**
 * Abre el panel (cierra el que hubiera) y le da el foco al título.
 * @param {any} doc
 * @param {{titulo: string, construir: (cuerpo: any, doc: any) => void}} contenido
 * @param {any} desde quien lo abrió: recibe el foco al cerrar
 */
export function abrirPanel(doc, { titulo, construir }, desde) {
  const hoja = elemento(doc, 'hoja');
  const cuerpo = elemento(doc, 'hoja-cuerpo');
  vaciar(cuerpo);
  poner(elemento(doc, 'hoja-titulo'), titulo);
  construir(cuerpo, doc);
  ESTADO.set(doc, { desde });
  fijarClase(hoja, 'abierta', true);
  elemento(doc, 'hoja-titulo').focus?.({ preventScroll: true });
}

/**
 * Cierra el panel y devuelve el foco. @param {any} doc
 * @returns {boolean} true si estaba abierto
 */
export function cerrarPanel(doc) {
  if (!panelAbierto(doc)) return false;
  fijarClase(elemento(doc, 'hoja'), 'abierta', false);
  const desde = ESTADO.get(doc)?.desde;
  ESTADO.delete(doc);
  if (desde?.isConnected !== false) desde?.focus?.({ preventScroll: true });
  return true;
}

/** Enlaza el botón «Cerrar» del panel. @param {any} doc */
export function instalarPanel(doc) {
  elemento(doc, 'hoja-cerrar').addEventListener('click', () => { cerrarPanel(doc); });
}

/** @param {any} doc @param {any} padre @param {string} etiqueta @param {string} texto @param {string[]} [clases] */
function hijo(doc, padre, etiqueta, texto, clases = []) {
  const el = crear(doc, etiqueta, clases);
  el.textContent = texto;
  padre.appendChild(el);
  return el;
}

/**
 * Contenido del panel de una caja.
 * @param {{filas: ReadonlyArray<readonly [string, string]>, mensajes: ReadonlyArray<string>, items: ReadonlyArray<any>}} p
 * @returns {(cuerpo: any, doc: any) => void}
 */
export function contenidoCaja(p) {
  return (cuerpo, doc) => {
    for (const [k, v] of p.filas) {
      const fila = crear(doc, 'div', ['panel-fila']);
      hijo(doc, fila, 'span', k, ['panel-k']);
      hijo(doc, fila, 'span', v, ['panel-v']);
      cuerpo.appendChild(fila);
    }
    for (const i of p.items) {
      const ev = crear(doc, 'div', ['panel-ev']);
      hijo(doc, ev, 'b', i.titulo);
      hijo(doc, ev, 'div', i.sub, ['panel-sub']);
      if (i.cuerpo !== '') hijo(doc, ev, 'pre', i.cuerpo, ['panel-pre']);
      cuerpo.appendChild(ev);
    }
    hijo(doc, cuerpo, 'h4', 'ÚLTIMOS MENSAJES');
    const lista = crear(doc, 'ul');
    for (const m of p.mensajes) hijo(doc, lista, 'li', m);
    if (p.mensajes.length === 0) hijo(doc, lista, 'li', 'sin mensajes aún');
    cuerpo.appendChild(lista);
  };
}

/**
 * Contenido del panel de una línea encendida: el mensaje completo y por dónde fue.
 * @param {{eventos: ReadonlyArray<{titulo: string, completo: string, via: string}>}} p
 * @returns {(cuerpo: any, doc: any) => void}
 */
export function contenidoLinea(p) {
  return (cuerpo, doc) => {
    for (const e of p.eventos) {
      const ev = crear(doc, 'div', ['panel-ev']);
      hijo(doc, ev, 'b', e.titulo);
      hijo(doc, ev, 'pre', e.completo, ['panel-pre']);
      if (e.via !== '') hijo(doc, ev, 'div', e.via, ['panel-sub']);
      cuerpo.appendChild(ev);
    }
  };
}
