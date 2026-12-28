// @ts-check
/**
 * El punto violeta de DECIDE (FORMA §9b.6c): un ítem NUEVO de la BANDEJA con la marca `· DECIDE` + PALABRA sale
 * de la caja de quien lo escribió hacia MISIÓN, por la ruta de siempre (si no hay remitente, desde ODIN · BANDEJA).
 * Se deriva en la página: ni el esquema ni el recolector llevan este evento. La identidad de un ítem es su
 * fecha y su remitente y, si varios la comparten, su orden de aparición dentro de esa clave; no su título ni su
 * posición en la lista. Reordenar la bandeja o editar un título no vuelve a animar. Límite: si se cambia la fecha
 * de un ítem ya visto, cuenta como nuevo y vuelve a animar.
 */
import { CAJA_POR_ID } from './grafo-tabla.mjs';
import { ruta } from './grafo-rutas.mjs';
import { MARCA_DECIDE } from './grafo-bandeja.mjs';
import { tsDeHora } from './grafo-eventos.mjs';

const ORIGEN_SIN_REMITENTE = 'bandeja';
const DESTINO = 'mision';

/** @param {string | null} fecha «dd-mm hh:mm» o «dd-mm» @returns {string} */
const horaDe = (fecha) => /(\d\d:\d\d)$/.exec(String(fecha))?.[1] ?? '';

/**
 * Los ítems con la marca, como eventos del flujo (con ruta hacia MISIÓN y color violeta). Los que no tienen
 * remitente conocido ni camino quedan fuera: no hay nada que recorrer.
 * @param {ReadonlyArray<import('./grafo-bandeja.mjs').ItemBandeja>} items
 * @param {number} generadaMs
 * @returns {ReadonlyArray<import('./grafo-eventos.mjs').FlujoEvento>}
 */
export function flujoDecide(items, generadaMs) {
  const salida = [];
  const repetidos = new Map();
  for (const i of items) {
    if (typeof i.titulo !== 'string' || !MARCA_DECIDE.test(i.titulo)) continue;
    const de = i.de !== null && CAJA_POR_ID.has(i.de) ? i.de : ORIGEN_SIN_REMITENTE;
    const hora = horaDe(i.fecha);
    const base = `decide|${i.fecha}|${de}`;
    const orden = repetidos.get(base) ?? 0;
    repetidos.set(base, orden + 1);
    const origen = /** @type {any} */ (CAJA_POR_ID.get(de)).etiqueta;
    const destino = /** @type {any} */ (CAJA_POR_ID.get(DESTINO)).etiqueta;
    salida.push(Object.freeze({
      clave: `${base}|${orden}`, ts: i.ts ?? (hora === '' ? generadaMs : tsDeHora(hora, generadaMs)), hora, tipo: 'DECIDE',
      de, para: DESTINO, texto: i.titulo, repo: null, primera: i.titulo, completo: typeof i.cuerpo !== 'string' || i.cuerpo === '' ? i.titulo : `${i.titulo}\n\n${i.cuerpo}`,
      titulo: `${origen} → ${destino} · ${hora} · ${i.titulo}`, color: /** @type {const} */ ('dec'), ruta: ruta(de, DESTINO),
    }));
  }
  return Object.freeze(salida);
}
