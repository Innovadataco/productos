// @ts-check
/**
 * La línea de la leyenda de «Otras» (contrato monitor-4 v0.7, `tokens.por_rol.otras_hoy`): qué hay dentro de «Otras» hoy.
 * Función pura, sin DOM. Es de hoy: no depende del rango ni del modo; las cifras son la suma de los 4 tipos. Con las dos partes en 0
 * no hay nada que decir y no sale línea (null). Solo conteos: la página no recibe ni dice nombres de tarea, títulos ni ids.
 */
import { formatoTokens } from './tokens-formato.mjs';

/** @param {number} n @param {string} uno @param {string} varios @returns {string} «1 tarea programada», «0 tareas programadas» */
const cuenta = (n, uno, varios) => `${formatoTokens(n, 'entero')} ${n === 1 ? uno : varios}`;

/** @param {{conversaciones: number, tokens: number}} g @param {string} uno @param {string} varios @returns {string} */
const parte = (g, uno, varios) => `${cuenta(g.conversaciones, uno, varios)} (${cuenta(g.tokens, 'token', 'tokens')})`;

/**
 * @param {{tareasProgramadas: {conversaciones: number, tokens: number}, sinRol: {conversaciones: number, tokens: number}}} o lo leído de `otras_hoy`
 * @returns {string | null}
 */
export function textoOtrasHoy(o) {
  const { tareasProgramadas: t, sinRol: s } = o;
  if (t.conversaciones === 0 && t.tokens === 0 && s.conversaciones === 0 && s.tokens === 0) return null;
  return `Otras hoy: ${parte(t, 'tarea programada', 'tareas programadas')} · ${parte(s, 'conversación sin rol reconocible', 'conversaciones sin rol reconocible')}`;
}
