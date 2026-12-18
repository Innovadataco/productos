// @ts-check
/**
 * Ultimo tablero abierto (operacion o mapa), recordado en el navegador. Es el UNICO modulo que toca el
 * almacenamiento local. Nada de lo que viene de ahi se cree: al leer y al guardar se valida contra la lista
 * cerrada, y cualquier fallo del navegador (bloqueado, sin cuota, sin soporte) se traga y da null o false.
 */

/** Clave del almacenamiento local. */
export const CLAVE_ULTIMO = 'cerebro.ultimo';

/** Tableros que se recuerdan (el Inicio no: es el punto de partida). */
export const ULTIMOS = Object.freeze(['operacion', 'mapa']);

/** @typedef {'operacion' | 'mapa'} Ultimo */

/**
 * @param {unknown} valor
 * @returns {Ultimo | null} el valor si esta en la lista cerrada; null en cualquier otro caso
 */
export function validarUltimo(valor) {
  return /** @type {Ultimo | null} */ (ULTIMOS.find((u) => u === valor) ?? null);
}

/**
 * @param {() => any} obtener da el almacenamiento (se llama dentro del try: el acceso mismo puede lanzar)
 * @returns {Ultimo | null}
 */
export function leerUltimo(obtener = () => globalThis.localStorage) {
  try {
    const almacen = obtener();
    return validarUltimo(almacen.getItem(CLAVE_ULTIMO));
  } catch {
    return null;
  }
}

/**
 * @param {unknown} valor
 * @param {() => any} obtener da el almacenamiento
 * @returns {boolean} true si se guardo; false si el valor no es valido o el navegador no dejo
 */
export function guardarUltimo(valor, obtener = () => globalThis.localStorage) {
  if (validarUltimo(valor) === null) return false;
  try {
    obtener().setItem(CLAVE_ULTIMO, /** @type {string} */ (valor));
    return true;
  } catch {
    return false;
  }
}
