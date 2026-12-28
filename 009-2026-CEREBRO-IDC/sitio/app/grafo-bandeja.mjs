// @ts-check
/**
 * Ítems de la BANDEJA para el grafo: los que esperan a Dirección (título con `· DECIDE` y una palabra en
 * mayúsculas), el último ítem y el último de un rol. La fecha del ítem no trae año: lo infiere `grafo-fecha.mjs`.
 */
import { NOMBRE_ROL, TEXTOS_FIJOS } from './textos.mjs';
import { tsDeFecha } from './grafo-fecha.mjs';
import { duracion } from './grafo-texto.mjs';
import { MARCA_DECIDE } from '../esquema/marcas.mjs';

/** La marca `· DECIDE` vive en `sitio/esquema/marcas.mjs` (solo la usa la consola `cerebro-2`); aquí se reexporta tal cual. */
export { MARCA_DECIDE };

/**
 * @typedef {Readonly<{
 *   de: string | null, para: string | null, titulo: string | null, cuerpo: string | null, fecha: string, ts: number | null,
 *   ruta: string, hace: string | null,
 * }>} ItemBandeja
 */

/** «{de} → {para}», o «Para {para}» sin remitente. @param {string | null} de @param {string | null} para */
function rutaDe(de, para) {
  const destino = para === null ? TEXTOS_FIJOS.sinDestino : (NOMBRE_ROL.get(para) ?? para);
  return de === null ? `Para ${destino}` : `${NOMBRE_ROL.get(de) ?? de} → ${destino}`;
}

/**
 * Los ítems con su instante y su antigüedad, en el orden de la foto.
 * @param {ReadonlyArray<Record<string, any>>} bandeja
 * @param {number} generadaMs
 * @param {number} ahoraMs
 * @returns {ReadonlyArray<ItemBandeja>}
 */
export function itemsDe(bandeja, generadaMs, ahoraMs) {
  return bandeja.map((i) => {
    const ts = tsDeFecha(i.fecha, generadaMs);
    return Object.freeze({
      de: i.de, para: i.para, titulo: i.titulo, cuerpo: i.cuerpo, fecha: i.fecha, ts, ruta: rutaDe(i.de, i.para),
      hace: ts === null ? null : duracion(ahoraMs - ts),
    });
  });
}

/** Del más viejo al más nuevo; los que no tienen instante, al final y sin cambiar su orden. @param {ReadonlyArray<ItemBandeja>} items */
const masViejosPrimero = (items) => [...items].sort((a, b) => (a.ts ?? Infinity) - (b.ts ?? Infinity));

/**
 * Los que esperan a Dirección, los más viejos arriba.
 * @param {ReadonlyArray<ItemBandeja>} items
 * @returns {ItemBandeja[]}
 */
export const itemsDecide = (items) => masViejosPrimero(items.filter((i) => typeof i.titulo === 'string' && MARCA_DECIDE.test(i.titulo)));

/**
 * El ítem más nuevo (opcionalmente solo de un remitente); sin instantes, el primero de la foto.
 * @param {ReadonlyArray<ItemBandeja>} items
 * @param {string} [de]
 * @returns {ItemBandeja | null}
 */
export function ultimoItem(items, de) {
  const propios = de === undefined ? items : items.filter((i) => i.de === de);
  const orden = [...propios].sort((a, b) => (b.ts ?? -Infinity) - (a.ts ?? -Infinity));
  return orden[0] ?? null;
}

/** Hay ítems y ninguno trae título: no se puede saber cuáles esperan a Dirección (la foto ya no lleva títulos). @param {ReadonlyArray<ItemBandeja>} items */
export const sinTitulos = (items) => items.length > 0 && items.every((i) => typeof i.titulo !== 'string');
