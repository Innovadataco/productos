// @ts-check
/**
 * Panel único (hoja inferior) del grafo: se abre al tocar una caja o una línea encendida. Un solo panel abierto a
 * la vez; Esc lo cierra y devuelve el foco a quien lo abrió. Todo el texto con `textContent`.
 */
import { elemento, fijarClase, vaciar, crear, poner, atributo, sinAtributo } from './dom.mjs';

/** @type {WeakMap<object, {desde: any, alterno: any}>} */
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
 * @param {any} [alterno] si `desde` ya no se puede enfocar, recibe el foco este (la caja de origen de una línea)
 */
export function abrirPanel(doc, { titulo, construir }, desde, alterno) {
  const hoja = elemento(doc, 'hoja');
  const cuerpo = elemento(doc, 'hoja-cuerpo');
  vaciar(cuerpo);
  poner(elemento(doc, 'hoja-titulo'), titulo);
  construir(cuerpo, doc);
  ESTADO.set(doc, { desde, alterno });
  atributo(elemento(doc, 'fondo'), 'inert', '');
  fijarClase(hoja, 'abierta', true);
  elemento(doc, 'hoja-titulo').focus?.({ preventScroll: true });
}

/** ¿Se puede enfocar? Conectado, visible para el lector y dentro del orden del foco. @param {any} el */
const enfocable = (el) => el !== undefined && el !== null && el.isConnected !== false
  && el.getAttribute?.('aria-hidden') !== 'true' && !['-1', null, undefined].includes(el.getAttribute?.('tabindex'));

/**
 * Cierra el panel y devuelve el foco: a quien lo abrió, o a su caja de origen, o a #mapa (que tiene tabindex -1). @param {any} doc
 * @returns {boolean} true si estaba abierto
 */
export function cerrarPanel(doc) {
  if (!panelAbierto(doc)) return false;
  fijarClase(elemento(doc, 'hoja'), 'abierta', false);
  const { desde, alterno } = ESTADO.get(doc) ?? {};
  ESTADO.delete(doc);
  sinAtributo(elemento(doc, 'fondo'), 'inert');
  const destino = [desde, alterno].find(enfocable) ?? elemento(doc, 'mapa');
  destino.focus?.({ preventScroll: true });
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
    if (p.filas.length > 0) {
      const lista = crear(doc, 'dl');
      for (const [k, v] of p.filas) {
        const fila = crear(doc, 'div', ['panel-fila']);
        hijo(doc, fila, 'dt', k, ['panel-k']);
        hijo(doc, fila, 'dd', v, ['panel-v']);
        lista.appendChild(fila);
      }
      cuerpo.appendChild(lista);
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
