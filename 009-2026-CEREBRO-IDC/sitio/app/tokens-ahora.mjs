// @ts-check
/**
 * Pinta la cifra «Ahora». Lo usan el Inicio y Control de operación: una sola ruta, así que el mismo monitor.json da el mismo texto.
 * Con dato, el número cuenta hasta su valor (o sale directo con movimiento reducido); «calculando…» y «sin dato» son texto fijo.
 */
import { contar, fijarTexto } from './numeros.mjs';
import { valorAhora, textoAhora } from './tokens-modelo.mjs';
import { formatoTokens } from './tokens-formato.mjs';

/** @param {number} n @returns {string} */
const entero = (n) => formatoTokens(n, 'entero');

/**
 * @param {any} el elemento que muestra la cifra
 * @param {unknown} tokens `monitor.tokens` (null, `{calculando: true}` o completo)
 */
export function pintarAhora(el, tokens) {
  const valor = valorAhora(tokens);
  if (valor === null) fijarTexto(el, textoAhora(tokens));
  else contar(el, valor, entero);
}
