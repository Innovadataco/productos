// @ts-check
/**
 * Panel lateral del Mapa vivo (☰ o tocar una fila). Mientras está abierto el resto de la página queda `inert`;
 * Esc o «Cerrar» lo cierran y el foco vuelve a quien lo abrió (o a ☰ si ya no existe).
 */
import { elemento } from './dom.mjs';
import { marcar, atributoMv } from './monitor-dom.mjs';

/** @type {WeakMap<object, any>} */
const ORIGEN = new WeakMap();

/** @param {any} doc @returns {boolean} */
export const lateralAbierto = (doc) => elemento(doc, 'mv-lateral').classList.contains('mv-abierto');

/** ¿Se puede devolverle el foco? Sigue en el documento y no está oculto. @param {any} el */
const enfocable = (el) => el !== undefined && el !== null && el.isConnected !== false;

/**
 * @param {any} doc
 * @param {any} desde quien lo abre: recibe el foco al cerrar
 */
export function abrirLateral(doc, desde) {
  if (lateralAbierto(doc)) return;
  ORIGEN.set(doc, desde);
  atributoMv(elemento(doc, 'mv-fondo'), 'inert', '');
  marcar(elemento(doc, 'mv-lateral'), 'mv-abierto', true);
  atributoMv(elemento(doc, 'mv-menu'), 'aria-expanded', 'true');
  elemento(doc, 'mv-lateral-t').focus?.({ preventScroll: true });
}

/**
 * @param {any} doc
 * @returns {boolean} true si estaba abierto
 */
export function cerrarLateral(doc) {
  if (!lateralAbierto(doc)) return false;
  marcar(elemento(doc, 'mv-lateral'), 'mv-abierto', false);
  elemento(doc, 'mv-fondo').removeAttribute('inert');
  atributoMv(elemento(doc, 'mv-menu'), 'aria-expanded', 'false');
  const destino = [ORIGEN.get(doc), elemento(doc, 'mv-menu')].find(enfocable);
  ORIGEN.delete(doc);
  destino.focus?.({ preventScroll: true });
  return true;
}
