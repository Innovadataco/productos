/**
 * Topes y ayudas de costo LINEAL del parser del TABLERO (`fuente-tablero.mjs`). El recolector es residente, de un solo hilo, y corre cada minuto: un TABLERO con una
 * linea o una celda hostil no puede bloquearlo. En la base, tres formas costaban CUADRATICO con ~1 MB (minutos): el enlace de markdown sin cierre (`[` o `[a](` repetido),
 * la normalizacion NFD de una cadena larga de marcas combinantes con clases de orden invertidas, y la puntuacion repetida antes de «en produccion <hex>» (expresion anclada al final).
 * Aqui estan las tres correcciones (sin cambiar la salida) y los TOPES que acotan el resto (texto, celda [4096 unidades UTF-16 crudas, no bytes], columnas, marcas seguidas; NO hay tope de linea: una celda enorme no debe llevarse las que le siguen): lo que pase de un tope se ignora y el parser avisa UNA vez, con una linea fija sin textos
 * (`AVISO_TABLERO_TOPE`, que registra `leerTablero`). Un TABLERO normal (decenas de KiB, celdas de cientos de caracteres) no llega a ninguno.
 */

const KIB = 1024;

/** Unidades UTF-16 del texto que se parsean, no bytes (el archivo ya llega acotado a `TOPE_BANDEJA_BYTES` por `leerTablero`; esto cubre a quien llame al parser directo). */
export const TOPE_TABLERO_CHARS = 1024 * KIB;
/**
 * Largo CRUDO de una celda, en UNIDADES UTF-16 de `String.length` (4096), NO en bytes y NO en caracteres visibles: cuenta el relleno de espacios de la celda (` texto `) y un caracter
 * fuera del plano basico (un emoji) cuenta dos. Lo que sigue se ignora, antes de cualquier expresion regular o normalizacion.
 */
export const TOPE_CELDA_CHARS = 4 * KIB;
/** Celdas por fila (la tabla real tiene siete): las de mas se ignoran. */
export const TOPE_COLUMNAS = 40;
/** Marcas combinantes SEGUIDAS que se conservan antes de normalizar; las de mas se descartan (una letra real lleva una, dos o tres). */
export const TOPE_MARCAS_SEGUIDAS = 8;

/** La unica linea de log cuando algun tope recorta el TABLERO: fija, sin textos ni rutas. */
export const AVISO_TABLERO_TOPE = 'aviso: tablero recortado por tope';

const PARENTESIS_ABRE = 40;
const ALTO_INICIO = 0xd800;
const ALTO_FIN = 0xdbff;

/** `texto.slice(0, max)` sin dejar un sustituto alto (la mitad de un par) al final. */
export function recortarA(texto, max) {
  const corte = texto.slice(0, max);
  const ultimo = corte.charCodeAt(corte.length - 1);
  return ultimo >= ALTO_INICIO && ultimo <= ALTO_FIN ? corte.slice(0, -1) : corte;
}

/**
 * Lo que `texto.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')` da, en UN recorrido: la expresion, con `[` o `[a](` sin cierre repetido, probaba cada `[` contra todo el resto (cuadratico).
 * El primer `]` tras un `[` decide por todos los `[` anteriores a el: si no le sigue `(` se salta hasta despues de el; si no hay `)` mas adelante, no habra enlace despues.
 * @param {string} texto
 * @returns {string} el texto con cada `[etiqueta](destino)` reemplazado por su etiqueta
 */
export function quitarEnlaces(texto) {
  let salida = '';
  let copiado = 0;
  let busca = 0;
  for (;;) {
    const abre = texto.indexOf('[', busca);
    if (abre < 0) break;
    const cierra = texto.indexOf(']', abre + 1);
    if (cierra < 0) break;
    if (texto.charCodeAt(cierra + 1) !== PARENTESIS_ABRE) { busca = cierra + 1; continue; }
    const fin = texto.indexOf(')', cierra + 2);
    if (fin < 0) break;
    salida += texto.slice(copiado, abre) + texto.slice(abre + 1, cierra);
    copiado = fin + 1;
    busca = copiado;
  }
  return copiado === 0 ? texto : salida + texto.slice(copiado);
}

const RE_PUNTUACION_FINAL = /^[\s:*·(,;.\u2013\u2014-]$/u;

/**
 * Lo que `texto.replace(/[\s:*·(,;.\u2013\u2014-]+$/u, '')` da, de atras hacia adelante: la expresion anclada solo al final reintentaba desde cada posicion de una tirada larga (cuadratico).
 * @param {string} texto
 * @returns {string} el texto sin los espacios y signos de puntuacion del final
 */
export function quitarPuntuacionFinal(texto) {
  let fin = texto.length;
  while (fin > 0 && RE_PUNTUACION_FINAL.test(texto[fin - 1])) fin -= 1;
  return texto.slice(0, fin);
}

const RE_MARCAS_LARGAS = new RegExp(`\\p{M}{${TOPE_MARCAS_SEGUIDAS + 1},}`, 'gu');

/**
 * Limita cada tirada de marcas combinantes a `TOPE_MARCAS_SEGUIDAS` ANTES de normalizar: el reordenamiento canonico de NFD es cuadratico en una tirada larga con clases en orden invertido.
 * @param {string} texto
 * @param {() => void} [alRecortar] se llama si alguna tirada se acorto
 * @returns {string}
 */
export function limitarMarcas(texto, alRecortar) {
  return texto.replace(RE_MARCAS_LARGAS, (tirada) => {
    alRecortar?.();
    return [...tirada].slice(0, TOPE_MARCAS_SEGUIDAS).join('');
  });
}
