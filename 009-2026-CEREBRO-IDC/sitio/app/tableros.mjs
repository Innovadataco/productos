// @ts-check
/**
 * Tableros de Cerebro: lista cerrada que usan la barra y el Home (una sola fuente).
 * Busca por comparacion estricta en la lista: ninguna clave de Object.prototype se cuela.
 */

/** @typedef {Readonly<{id: string, href: string, tecla: string, texto: string}>} Tablero */

/** @type {readonly Tablero[]} */
export const TABLEROS = Object.freeze([
  Object.freeze({ id: 'inicio', href: './', tecla: '0', texto: 'Inicio' }),
  Object.freeze({ id: 'operacion', href: 'index.html', tecla: '1', texto: 'Control de operación' }),
  Object.freeze({ id: 'mapa', href: 'monitor.html', tecla: '2', texto: 'Mapa vivo' }),
]);

/**
 * @param {unknown} id
 * @returns {Tablero | null} el tablero con ese id, o null si no hay
 */
export function tableroPorId(id) {
  return TABLEROS.find((t) => t.id === id) ?? null;
}

/**
 * @param {unknown} tecla
 * @returns {Tablero | null} el tablero con esa tecla, o null si no hay
 */
export function tableroPorTecla(tecla) {
  return TABLEROS.find((t) => t.tecla === tecla) ?? null;
}
