// @ts-check
/**
 * Formato es-CO de las cifras de tokens: punto de miles, coma decimal. Una sola función pura (`formatoTokens`) que no
 * depende del ICU del navegador: el Inicio y Control de operación escriben la misma cifra con el mismo texto.
 */

/** Lo que se muestra cuando una cifra no existe o no vale (igual que el Inicio). */
export const SIN_DATO = 'sin dato';
/** Lo que se muestra hasta la primera lectura. */
export const CARGANDO = 'cargando';
const MIL = 10 ** 3;
const MILLON = 10 ** 6;
const DECIMA_MILLON = 10 ** 5;
const MILLONES_PARA_ENTERO = 10 ** 3;
const DECIMAS = 10;
const MENOR_VISIBLE = 500;
const DECIMALES_MENUDOS = 3;
const MESES = Object.freeze(['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']);
const RE_MES = /^\d{4}-(0[1-9]|1[0-2])$/;

/** @param {number} n entero no negativo @returns {string} con punto de miles */
const agrupar = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** Menos de un millón: hasta 3 decimales sin ceros de relleno; con consumo nunca dice 0. @param {number} n @returns {string} */
function menudo(n) {
  if (n === 0) return '0 M';
  if (n < MENOR_VISIBLE) return '<0,001 M';
  const milesimas = Math.round(n / MIL);
  const texto = (milesimas / MIL).toFixed(DECIMALES_MENUDOS).replace('.', ',').replace(/0+$/, '');
  return `${texto} M`;
}

/** @param {number} n tokens @returns {string} p. ej. `656,9 M` o `2.439 M` */
function enMillones(n) {
  if (n < MILLON) return menudo(n);
  const decimas = Math.round(n / DECIMA_MILLON);
  if (decimas >= MILLONES_PARA_ENTERO * DECIMAS) return `${agrupar(Math.round(n / MILLON))} M`;
  return `${Math.floor(decimas / DECIMAS)},${decimas % DECIMAS} M`;
}

/**
 * @param {unknown} n tokens
 * @param {'entero' | 'millones'} modo `entero`: 413.265 · `millones`: 656,9 M (2.439 M desde 1.000 M)
 * @returns {string} el texto, o «sin dato» si `n` no es un entero no negativo seguro
 */
export function formatoTokens(n, modo) {
  if (modo !== 'entero' && modo !== 'millones') throw new TypeError(`modo desconocido: ${String(modo)}`);
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) return SIN_DATO;
  return modo === 'entero' ? agrupar(n) : enMillones(n);
}

/** @param {unknown} mes `AAAA-MM` @returns {string} el nombre del mes en español, o texto vacío si no vale */
export function nombreMes(mes) {
  const m = typeof mes === 'string' ? RE_MES.exec(mes) : null;
  return m === null ? '' : MESES[Number(m[1]) - 1];
}

const CIEN = 100;
const CENTESIMA = 0.0001;
const UNA_CENTESIMA = 0.01;

/** @param {number} a parte @param {number} b total @returns {string} p. ej. `96,9 %`, `0,62 %`, `< 0,01 %` o `0 %` si no hay total */
export function formatoPorcentaje(a, b) {
  if (!(b > 0)) return '0 %';
  const f = a / b;
  if (a > 0 && f < CENTESIMA) return '< 0,01 %';
  const texto = (f * CIEN).toFixed(f < UNA_CENTESIMA ? 2 : 1).replace(/\.?0+$/, '').replace('.', ',');
  return `${texto === '' ? '0' : texto} %`;
}
