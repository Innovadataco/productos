// @ts-check
/**
 * Clases que el código puede poner en el panel de tokens, los plegables y la entrada del flujo: lista cerrada.
 * La CSP no admite estilos en línea ni la API de estilo del elemento desde el código, así que alturas y anchos van por clases de paso
 * (`pc-0` a `pc-100`, un paso = 1 %): cada una fija una variable CSS en `estilos/tokens.css`.
 */

const PASOS = 100;
/** Las clases de paso, `pc-0` a `pc-100`. */
export const CLASES_PASO = Object.freeze(Array.from({ length: PASOS + 1 }, (_, i) => `pc-${i}`));

/** La clase de un paso entero de 0 a 100. @param {number} paso @returns {string} */
export function clasePaso(paso) {
  if (!Number.isInteger(paso) || paso < 0 || paso > PASOS) throw new RangeError(`paso fuera de 0 a ${PASOS}: ${String(paso)}`);
  return CLASES_PASO[paso];
}

/** Una por clase de tokens (del contrato) y por estado de columna, más las de los plegables y la entrada del flujo. */
export const CLASES_TOKENS = Object.freeze([
  'abierto', 'salta-a', 'salta-b', 'entra-a', 'entra-b',
  'tk-col', 'hecha', 'actual', 'tk-ley', 'tk-k', 'tk-c-salida', 'tk-c-entrada', 'tk-c-cache_escrita', 'tk-c-cache_leida',
  ...CLASES_PASO,
]);
