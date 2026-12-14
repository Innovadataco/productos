/**
 * Texto libre de las fuentes (cerebro-2): sin filtro ni enmascarado, solo con tope de largo. Los
 * topes son los del esquema (`sitio/esquema/esquema.mjs`); una prueba los cruza.
 */
export const TOPE_TITULO = 300;
export const TOPE_TEXTO = 4000;

const ELIPSIS = '…';
const RE_SUSTITUTO_SUELTO = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/** Un sustituto UTF-16 suelto no se escribe en UTF-8: se cambia por U+FFFD. */
const sanear = (texto) => texto.replace(RE_SUSTITUTO_SUELTO, '\ufffd');

/**
 * @param {unknown} texto
 * @param {number} max largo máximo en unidades UTF-16 (entero positivo)
 * @returns {string} el texto tal cual si cabe; si no, recortado y terminado en «…», sin partir un par
 *   sustituto. Lo que no es texto, o un tope inválido, da cadena vacía.
 */
export function cortar(texto, max) {
  if (typeof texto !== 'string' || !Number.isInteger(max) || max < 1) return '';
  const limpio = sanear(texto);
  if (limpio.length <= max) return limpio;
  let fin = max - ELIPSIS.length;
  const ultimo = limpio.charCodeAt(fin - 1);
  if (fin > 0 && ultimo >= 0xd800 && ultimo <= 0xdbff) fin -= 1;
  return `${limpio.slice(0, fin)}${ELIPSIS}`;
}
