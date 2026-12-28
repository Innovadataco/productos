// @ts-check
/**
 * Clases que el código puede poner en el panel de tokens, los plegables y la entrada del flujo: lista cerrada.
 * La CSP no admite estilos en línea ni la API de estilo del elemento desde el código, así que alturas y anchos van por clases de paso
 * (`pc-0` a `pc-100`, un paso = 1 %): cada una fija una variable CSS en `estilos/tokens.css`.
 */

import { IDS_ROL } from './tokens-roles.mjs';

const PASOS = 100;
/** Las clases de paso, `pc-0` a `pc-100`. */
export const CLASES_PASO = Object.freeze(Array.from({ length: PASOS + 1 }, (_, i) => `pc-${i}`));

/** La clase de un paso entero de 0 a 100. @param {number} paso @returns {string} */
export function clasePaso(paso) {
  if (!Number.isInteger(paso) || paso < 0 || paso > PASOS) throw new RangeError(`paso fuera de 0 a ${PASOS}: ${String(paso)}`);
  return CLASES_PASO[paso];
}

/** Las clases del panel por rol (prefijo `rr-`) y el color de cada rol (`rol-<id>`, de la tabla `tokens-roles.mjs`). */
export const CLASES_ROL = Object.freeze([
  'rr-col', 'rr-seg', 'rr-sin', 'rr-hoy', 'rr-alarma', 'rr-activa', 'rr-fila', 'rr-fuera', 'rr-alerta', 'rr-sinbase', 'rr-linea', 'rr-g1', 'rr-marca',
  'rr-t', 'rr-tipo', 'rr-ahora-fila', 'rr-pulso', 'rr-pt', 'rr-pista', 'rr-r', 'rr-h', 'rr-nom', 'rr-num', 'rr-v', 'rr-ya', 'rr-rojo', 'rr-aviso-sin-base',
  'rr-vacio', 'rr-fa-lista', 'rr-fa', 'rr-fa-h', 'rr-fa-t', 'rr-pos-0', 'rr-pos-1', 'rr-pos-2', 'rr-pos-3', 'rr-pos-4',
  ...IDS_ROL.map((id) => `rol-${id}`),
]);

/** Una por clase de tokens (del contrato) y por estado de columna, más las de los plegables y la entrada del flujo. */
export const CLASES_TOKENS = Object.freeze([
  'abierto', 'tk-sd', 'salta-a', 'salta-b', 'entra-a', 'entra-b',
  'tk-col', 'hecha', 'actual', 'tk-ley', 'tk-k', 'tk-c-salida', 'tk-c-entrada', 'tk-c-cache_escrita', 'tk-c-cache_leida',
  ...CLASES_PASO, ...CLASES_ROL,
]);
