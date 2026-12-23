// @ts-check
/**
 * Alertas de consumo anormal en el panel por rol: cuáles caen en un rango o en una columna, su texto y la leyenda.
 * La leyenda nunca queda en silencio: dice cuántas hay (o que no hay) y qué roles no tienen base suficiente para alertar.
 */
import { formatoTokens } from './tokens-formato.mjs';
import { rolDe } from './tokens-roles.mjs';

/** @typedef {Readonly<{rol: string, hora: string, veces: number, tokens: number, promedio: number}>} Alerta */

const SIN_BASE = 'sin base suficiente para alertar';

/** @param {number} v @returns {string} 1 decimal con coma */
const veces = (v) => String(v).replace('.', ',');
/** @param {string} f AAAA-MM-DD @returns {string} DD-MM */
const ddmm = (f) => `${f.slice(8, 10)}-${f.slice(5, 7)}`;

/**
 * Las alertas del rango: las de hoy (rango «Hoy») o las de `desde` en adelante, de la más vieja a la más nueva.
 * @param {readonly Alerta[]} alertas @param {string} desde primer día que cuenta @param {boolean} soloHoy @returns {Alerta[]}
 */
export function alertasDe(alertas, desde, soloHoy) {
  return alertas.filter((a) => (soloHoy ? a.hora.slice(0, 10) === desde : a.hora.slice(0, 10) >= desde)).sort((x, y) => (x.hora < y.hora ? -1 : x.hora > y.hora ? 1 : 0));
}

/** Las de una columna: por hora (`AAAA-MM-DDTHH`) o por día (`AAAA-MM-DD`). @param {readonly Alerta[]} alertas @param {string} clave @param {boolean} porHora */
export function alertasDeColumna(alertas, clave, porHora) {
  return alertas.filter((a) => (porHora ? a.hora === clave : a.hora.slice(0, 10) === clave));
}

/**
 * @param {Alerta} a
 * @param {boolean} corto una línea del desglose, o la frase de la franja
 * @param {number} [umbral]
 */
export function textoAlerta(a, corto, umbral = 0) {
  const nombre = rolDe(a.rol)?.nombre ?? a.rol;
  const hh = a.hora.slice(11);
  if (corto) return `⚠ Consumo anormal · ${nombre} · ${hh}:00 · ${veces(a.veces)}× su promedio`;
  const m = (/** @type {number} */ n) => formatoTokens(n, 'millones');
  return `⚠ Consumo anormal: ${nombre} gastó ${m(a.tokens)} en la hora de las ${hh}:00 del ${ddmm(a.hora)}, ${veces(a.veces)} veces su promedio por hora (${m(a.promedio)}). Umbral: ${umbral}×.`;
}

/**
 * @param {number} cuantas alertas del rango @param {number} umbral @param {readonly string[]} sinBase roles sin base
 * @returns {string}
 */
export function leyendaAlerta(cuantas, umbral, sinBase) {
  const base = cuantas === 0
    ? `Sin alertas de consumo anormal en el rango (umbral ${umbral}× el promedio por hora del rol).`
    : `Alerta cuando un rol gasta en una hora ${umbral}× o más su promedio por hora (umbral ${umbral}×).`;
  if (sinBase.length === 0) return base;
  const nombres = sinBase.map((id) => rolDe(id)?.nombre ?? id).join(', ');
  return `${base} ${nombres}: ${SIN_BASE}.`;
}
