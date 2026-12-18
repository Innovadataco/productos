// @ts-check
/**
 * Hora de Bogotá y lectura de `generada` (FORMA §2, §7, §8).
 * Sin `Date` local: `generada` se parte con una expresión y la zona es fija (-05:00).
 */

/** Un minuto, en milisegundos: unidad física de la que se derivan los demás tiempos. */
export const MS_MINUTO = 60 * 1000;
export const DESFASE_BOGOTA_H = 5;
const ANIO_MINIMO = 1970;

/** Tope de edad de una foto viva, en milisegundos (15 min exactos siguen vivos). */
export const EDAD_MAXIMA_MS = 15 * MS_MINUTO;

/** Adelanto máximo de `generada` sobre el reloj del navegador (FORMA §8): 5 min exactos no fallan. */
export const ADELANTO_MAXIMO_MS = 5 * MS_MINUTO;

const FORMATO_GENERADA = /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2})-05:00$/;
const INVALIDA = Object.freeze({ ok: false });

const HORAS_DIA = 24;
const MIN_HORA = 60;
const SEG_MINUTO = 60;

/** @param {number} n @returns {string} */
const dos = (n) => String(n).padStart(2, '0');

/**
 * Hora de Bogotá con aritmética fija de -5 h (como `generada`), sin formateadores de zona del navegador.
 * @param {number} ahoraMs instante en ms UTC
 * @returns {string} `HH:MM:SS` 24 h; texto vacío si el instante no es un número finito
 */
export function horaBogota(ahoraMs) {
  if (typeof ahoraMs !== 'number' || !Number.isFinite(ahoraMs)) return '';
  const local = Math.floor(ahoraMs / 1000) - DESFASE_BOGOTA_H * MIN_HORA * SEG_MINUTO;
  const enElDia = ((local % (HORAS_DIA * MIN_HORA * SEG_MINUTO)) + HORAS_DIA * MIN_HORA * SEG_MINUTO) % (HORAS_DIA * MIN_HORA * SEG_MINUTO);
  const horas = Math.floor(enElDia / (MIN_HORA * SEG_MINUTO));
  const minutos = Math.floor(enElDia / SEG_MINUTO) % MIN_HORA;
  return `${dos(horas)}:${dos(minutos)}:${dos(enElDia % SEG_MINUTO)}`;
}

/**
 * Lee `AAAA-MM-DDTHH:MM-05:00` sin `Date` local ni zona del navegador.
 * @param {unknown} texto
 * @returns {Readonly<{ok: true, hora: string, dia: string, epocaMs: number}> | Readonly<{ok: false}>}
 */
export function leerGenerada(texto) {
  if (typeof texto !== 'string') return INVALIDA;
  const m = FORMATO_GENERADA.exec(texto);
  if (m === null) return INVALIDA;
  const [anio, mes, dia, hora, minuto] = m.slice(1).map(Number);
  if (anio < ANIO_MINIMO || hora > 23 || minuto > 59) return INVALIDA;
  const epocaMs = Date.UTC(anio, mes - 1, dia, hora + DESFASE_BOGOTA_H, minuto);
  const ida = new Date(Date.UTC(anio, mes - 1, dia));
  const existe = mes >= 1 && mes <= 12 && ida.getUTCMonth() === mes - 1 && ida.getUTCDate() === dia;
  if (!existe) return INVALIDA;
  return Object.freeze({ ok: true, hora: `${m[4]}:${m[5]}`, dia: `${m[3]}-${m[2]}`, epocaMs });
}

/**
 * @param {number} epocaMs instante de la foto, ms UTC
 * @param {number} ahoraMs instante actual, ms UTC
 * @returns {number} edad en ms
 */
export function edadMs(epocaMs, ahoraMs) {
  return ahoraMs - epocaMs;
}

/**
 * @param {number} epocaMs
 * @param {number} ahoraMs
 * @returns {boolean} true si la foto tiene más de 15 min exactos
 */
export function esVieja(epocaMs, ahoraMs) {
  return edadMs(epocaMs, ahoraMs) > EDAD_MAXIMA_MS;
}

/**
 * @param {number} epocaMs instante de la foto, ms UTC
 * @param {number} ahoraMs instante actual, ms UTC
 * @returns {boolean} true si la foto va más adelante del reloj de lo que se tolera
 */
export function esAdelantada(epocaMs, ahoraMs) {
  return epocaMs - ahoraMs > ADELANTO_MAXIMO_MS;
}
