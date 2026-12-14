// @ts-check
/**
 * Texto de las cajas del grafo: recorte con «…» según una medida inyectable (en el navegador, la longitud del
 * texto SVG; en las pruebas, una medida falsa) y duración legible («12 min», «2 d 4 h»).
 */

const MS_SEGUNDO = 1000;
const MS_MINUTO = 60 * MS_SEGUNDO;
const MS_HORA = 60 * MS_MINUTO;
const MS_DIA = 24 * MS_HORA;
const PUNTOS = '…';

/** @typedef {(texto: string) => number} Medida */

/**
 * El texto más largo (por caracteres completos) que, con «…», cabe en `maxW`.
 * @param {string} texto
 * @param {number} maxW
 * @param {Medida} ancho
 * @returns {string}
 */
export function recortar(texto, maxW, ancho) {
  if (ancho(texto) <= maxW) return texto;
  const letras = [...texto];
  let bajo = 0;
  let alto = letras.length;
  while (bajo < alto) {
    const medio = Math.ceil((bajo + alto) / 2);
    if (ancho(letras.slice(0, medio).join('').trimEnd() + PUNTOS) <= maxW) bajo = medio; else alto = medio - 1;
  }
  return letras.slice(0, bajo).join('').trimEnd() + PUNTOS;
}

/**
 * Parte un texto en hasta `lineas` líneas que caben en `maxW`; la última se recorta con «…».
 * @param {string} texto
 * @param {number} maxW
 * @param {Medida} ancho
 * @param {number} lineas
 * @returns {string[]}
 */
export function partir(texto, maxW, ancho, lineas) {
  const palabras = texto.split(' ');
  const salida = [];
  let resto = palabras;
  while (salida.length < lineas - 1 && resto.length > 0) {
    let n = 1;
    while (n < resto.length && ancho(resto.slice(0, n + 1).join(' ')) <= maxW) n += 1;
    salida.push(recortar(resto.slice(0, n).join(' '), maxW, ancho));
    resto = resto.slice(n);
  }
  if (resto.length > 0 || salida.length === 0) salida.push(recortar(resto.join(' '), maxW, ancho));
  return salida;
}

/**
 * «40 s», «12 min», «3 h», «2 d 4 h».
 * @param {number} ms
 * @returns {string}
 */
export function duracion(ms) {
  const t = Number.isFinite(ms) && ms > 0 ? ms : 0;
  if (t < MS_MINUTO) return `${Math.floor(t / MS_SEGUNDO)} s`;
  if (t < MS_HORA) return `${Math.floor(t / MS_MINUTO)} min`;
  if (t < MS_DIA) return `${Math.floor(t / MS_HORA)} h`;
  const dias = Math.floor(t / MS_DIA);
  const horas = Math.floor((t % MS_DIA) / MS_HORA);
  return horas === 0 ? `${dias} d` : `${dias} d ${horas} h`;
}

const UNIDAD_BREVE = Object.freeze({ s: 's', min: 'm', h: 'h', d: 'd' });
const RE_DESDE = /^(.*) · desde hace (\d+) (s|min|h|d)(?: \d+ h)?$/su;

/**
 * Pasa la antigüedad del final al principio y abreviada: «x · desde hace 3 min» → «3m · x». Sin antigüedad, igual.
 * @param {string} linea2
 * @returns {string}
 */
export function conEdadAlInicio(linea2) {
  const m = RE_DESDE.exec(linea2);
  return m === null ? linea2 : `${m[2]}${UNIDAD_BREVE[/** @type {'s' | 'min' | 'h' | 'd'} */ (m[3])]} · ${m[1]}`;
}
