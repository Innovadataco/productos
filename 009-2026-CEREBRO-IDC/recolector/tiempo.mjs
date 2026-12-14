/**
 * Hora de Bogota con desfase fijo de -5 h (Colombia no tiene horario de verano)
 * y getters UTC: no depende de la variable `TZ` del proceso.
 */

const DESFASE_MS = 5 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Fecha "de pared" de Bogota: sus getters UTC dan la hora local de Bogota.
 * @param {number} ms
 * @returns {Date}
 */
function paredBogota(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) throw new RangeError('ms no valido');
  return new Date(ms - DESFASE_MS);
}

/**
 * @param {number} n
 * @param {number} ancho
 * @returns {string}
 */
function cero(n, ancho) {
  return String(n).padStart(ancho, '0');
}

/**
 * Hora de Bogota como `HH:MM`.
 * @param {number} ms milisegundos desde la epoca
 * @returns {string}
 */
export function horaBogota(ms) {
  const d = paredBogota(ms);
  return `${cero(d.getUTCHours(), 2)}:${cero(d.getUTCMinutes(), 2)}`;
}

/**
 * Valor del campo `generada`: `AAAA-MM-DDTHH:MM-05:00`.
 * @param {number} ms
 * @returns {string}
 */
export function generada(ms) {
  const d = paredBogota(ms);
  const fecha = `${cero(d.getUTCFullYear(), 4)}-${cero(d.getUTCMonth() + 1, 2)}-${cero(d.getUTCDate(), 2)}`;
  return `${fecha}T${horaBogota(ms)}-05:00`;
}

/**
 * Instante (ms) de las 00:00 de Bogota del dia al que pertenece `ms`.
 * @param {number} ms
 * @returns {number}
 */
export function inicioDiaBogota(ms) {
  const d = paredBogota(ms);
  return Math.floor(d.getTime() / DIA_MS) * DIA_MS + DESFASE_MS;
}

/** Mayor instante que `Date` representa, menos dos dias de margen para las ventanas. */
const LIMITE_MS = 8.64e15 - 2 * DIA_MS;

/**
 * @param {unknown} ms
 * @returns {boolean} un instante finito que `Date` representa, con margen para restar ventanas
 */
export function fechaValida(ms) {
  return typeof ms === 'number' && Number.isFinite(ms) && Math.abs(ms) <= LIMITE_MS;
}
