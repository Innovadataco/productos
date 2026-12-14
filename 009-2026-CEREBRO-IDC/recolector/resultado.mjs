/**
 * Resultados del recolector: siempre `{ ok: true, valor }` o `{ ok: false, codigo }`,
 * congelados. Nunca llevan el texto de una excepción: el de `JSON.parse` trae
 * fragmentos de la entrada.
 */

/**
 * Congela un valor y todo lo que contiene (los `Buffer` no se pueden congelar y se dejan).
 * @template T
 * @param {T} valor
 * @returns {T}
 */
export function congelar(valor) {
  if (valor !== null && typeof valor === 'object' && !ArrayBuffer.isView(valor) && !Object.isFrozen(valor)) {
    Object.freeze(valor);
    for (const hijo of Object.values(valor)) congelar(hijo);
  }
  return valor;
}

/**
 * @template T
 * @param {T} valor
 * @returns {Readonly<{ok: true, valor: T}>}
 */
export function ok(valor) {
  return Object.freeze({ ok: true, valor: congelar(valor) });
}

/**
 * @param {string} codigo
 * @returns {Readonly<{ok: false, codigo: string}>}
 */
export function falla(codigo) {
  return Object.freeze({ ok: false, codigo });
}
