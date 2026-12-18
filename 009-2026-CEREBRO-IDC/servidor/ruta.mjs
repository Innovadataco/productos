// Traducción de la ruta pedida a segmentos seguros. Decodifica una sola vez, por segmento.
import { extname } from 'node:path';
import { INDICE, MIME, SUFIJOS_PROHIBIDOS } from './constantes.mjs';

const PROHIBIDOS = /[\u0000-\u001f\u007f-\u009f/\\]/;

/** @param {string} crudo @returns {string | null} */
function decodificar(crudo) {
  try {
    const s = decodeURIComponent(crudo);
    return PROHIBIDOS.test(s) || s.startsWith('.') ? null : s;
  } catch {
    return null;
  }
}

/**
 * Parte la URL cruda en segmentos de archivo, o devuelve null si algo huele a escape.
 * `/` equivale a home.html (el Home; index.html y monitor.html se sirven por su ruta). Una barra final (carpeta) o un segmento vacío intermedio dan null.
 * @param {string | undefined} urlCruda
 * @returns {readonly string[] | null}
 */
export function segmentosSeguros(urlCruda) {
  const ruta = (urlCruda ?? '').split(/[?#]/, 1)[0];
  if (!ruta.startsWith('/')) return null;
  if (ruta === '/') return [INDICE];
  const decodificados = ruta.slice(1).split('/').map(decodificar);
  if (decodificados.some((s) => s === null || s === '')) return null;
  return decodificados;
}

/** Tipo MIME del último segmento, o null si la extensión no está en la lista cerrada o está vedada. */
export function tipoDe(segmentos) {
  const nombre = segmentos[segmentos.length - 1];
  if (SUFIJOS_PROHIBIDOS.some((sufijo) => nombre.endsWith(sufijo))) return null;
  return MIME.get(extname(nombre)) ?? null;
}
