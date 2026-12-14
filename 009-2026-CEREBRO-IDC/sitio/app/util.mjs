// @ts-check
/** Auxiliares de validación de la vista, compartidos por `vista.mjs` y `consola.mjs`. */

/**
 * @param {string} texto
 * @param {string} color
 * @returns {Readonly<{texto: string, color: string}>}
 */
export const celda = (texto, color) => Object.freeze({ texto, color });

/**
 * @param {unknown} v
 * @param {number} min
 * @param {number} max
 * @returns {v is number}
 */
export const esEntero = (v, min, max) => Number.isInteger(v) && /** @type {number} */ (v) >= min && /** @type {number} */ (v) <= max;

/**
 * @param {unknown} v
 * @returns {v is Record<string, unknown>}
 */
export const esObjeto = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * El objeto tiene exactamente estas claves propias, ni una más ni una menos.
 * @param {unknown} obj
 * @param {readonly string[]} claves
 * @returns {obj is Record<string, unknown>}
 */
export function tieneClaves(obj, claves) {
  if (!esObjeto(obj)) return false;
  const propias = Object.keys(obj);
  return propias.length === claves.length && claves.every((c) => Object.hasOwn(obj, c));
}

/**
 * @template V
 * @param {ReadonlyMap<string, V>} tabla
 * @param {unknown} clave
 * @returns {V | undefined}
 */
export const buscar = (tabla, clave) => (typeof clave === 'string' ? tabla.get(clave) : undefined);

/** Largo máximo de un texto en la consola de una sola línea (FORMA §6.1). */
export const LARGO_LINEA = 140;

/**
 * Un texto en una sola línea: saltos de línea y tabuladores como espacios, cortado con «…» a 140 caracteres.
 * @param {string} texto
 * @returns {string}
 */
export function aUnaLinea(texto) {
  const plano = [...texto.replace(/[\r\n\t]+/g, ' ')];
  return plano.length <= LARGO_LINEA ? plano.join('') : `${plano.slice(0, LARGO_LINEA - 1).join('')}…`;
}
