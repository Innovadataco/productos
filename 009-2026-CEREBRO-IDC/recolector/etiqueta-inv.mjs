/**
 * Etiqueta de las filas Area=INV del TABLERO: el titulo real nunca sale. Se reduce a una CATEGORIA de una lista
 * cerrada, por palabra clave (sin mayusculas ni tildes, por prefijo de palabra). Si el titulo tiene palabras de varias
 * categorias gana la primera de la lista; si no cae ninguna, `Inversiones`. Dos o mas filas de la misma categoria
 * llevan numeral por su posicion en el TABLERO; una unica no.
 */

import { RE_ETIQUETA_INV } from '../sitio/esquema/monitor-esquema.mjs';

export { RE_ETIQUETA_INV };

const RE_PALABRAS = /[^a-z0-9]+/;

/** Categorias en orden de precedencia: la etiqueta y la regla que cada palabra (ya sin tildes) debe cumplir. */
const CATEGORIAS = Object.freeze([
  ['Ahorro', /^ahorr/],
  ['Acciones', /^(accion|portafolio|trii$)/],
  ['Crédito', /^(credit|prestam|deud)/],
  ['Inmueble', /^(aptos?$|lotes?$|inmueble|vivienda)/],
  ['Impuestos', /^(retenci|dian$|impuest)/],
]);
const SIN_CATEGORIA = 'Inversiones';

const palabrasDe = (titulo) => titulo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(RE_PALABRAS).filter((p) => p !== '');

/** @returns {string} la categoria de un titulo real; nunca devuelve parte del titulo */
export function categoriaInv(titulo) {
  const palabras = palabrasDe(typeof titulo === 'string' ? titulo : '');
  const hallada = CATEGORIAS.find(([, regla]) => palabras.some((p) => regla.test(p)));
  return hallada === undefined ? SIN_CATEGORIA : hallada[0];
}

/**
 * @param {ReadonlyArray<string>} titulos los titulos reales de las filas INV, en el orden del TABLERO
 * @returns {string[]} la etiqueta de cada una, en el mismo orden
 */
export function etiquetasInv(titulos) {
  const categorias = titulos.map(categoriaInv);
  const total = new Map();
  for (const c of categorias) total.set(c, (total.get(c) ?? 0) + 1);
  const visto = new Map();
  return categorias.map((c) => {
    const n = (visto.get(c) ?? 0) + 1;
    visto.set(c, n);
    return total.get(c) > 1 ? `${c} ${n}` : c;
  });
}
