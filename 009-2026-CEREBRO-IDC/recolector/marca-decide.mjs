/**
 * La marca de decision de la BANDEJA, dada por el operador con `--marca-decide <literal>` (fuera del repo).
 * Modulo puro: sin disco, sin reloj y sin importar nada. El literal es un dato externo: se busca como TEXTO con
 * `indexOf` y nunca arma una expresion regular (las que hay aqui son fijas).
 */

const LARGO_MIN = 6;
const LARGO_MAX = 64;
const LETRAS_MIN = 4;
const PROHIBIDOS = /[\p{Cc}\p{Cf}\p{Co}\p{Zl}\p{Zp}\ufffd]/u;
const ESPACIO_AL_BORDE_O_DOBLE = /^\s|\s$|\s\s/u;
const UNA_LETRA = /\p{L}/gu;
const EMPIEZA_CON_LETRA = /^\p{L}/u;

/**
 * @param {unknown} literal
 * @returns {boolean} 6 a 64 unidades, ya en NFC, con al menos 4 letras, sin controles, formato, uso privado, U+FFFD ni
 *   separadores de linea o de parrafo, sin espacios al borde ni dos seguidos y sin empezar con `--` (no se confunde con una opcion)
 */
export function marcaDecideValida(literal) {
  return typeof literal === 'string'
    && literal.length >= LARGO_MIN && literal.length <= LARGO_MAX
    && literal.normalize('NFC') === literal
    && !PROHIBIDOS.test(literal)
    && !ESPACIO_AL_BORDE_O_DOBLE.test(literal)
    && (literal.match(UNA_LETRA) ?? []).length >= LETRAS_MIN
    && !literal.startsWith('--');
}

/** NFC, cada tramo de espacios a uno solo y el punto medio con o sin espacio detras a «· ». */
function normalizar(texto) {
  return texto.normalize('NFC').replace(/\s+/gu, ' ').replace(/\u00b7 ?/gu, '\u00b7 ');
}

/**
 * @param {unknown} literal el valor de `--marca-decide`
 * @returns {Readonly<{lleva: (titulo: unknown) => boolean}>|null} `null` si no hay literal o es invalido
 */
export function crearMarcaDecide(literal) {
  if (!marcaDecideValida(literal)) return null;
  const buscada = normalizar(literal).trimEnd();
  const lleva = (titulo) => {
    if (typeof titulo !== 'string') return false;
    const texto = normalizar(titulo);
    for (let i = texto.indexOf(buscada); i !== -1; i = texto.indexOf(buscada, i + 1)) {
      if (!EMPIEZA_CON_LETRA.test(texto.slice(i + buscada.length))) return true;
    }
    return false;
  };
  return Object.freeze({ lleva });
}
