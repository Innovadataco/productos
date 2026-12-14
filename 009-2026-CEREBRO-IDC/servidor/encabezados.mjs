// Lectura cerrada de sitio/_headers: única fuente de los encabezados de seguridad.
import { readFile } from 'node:fs/promises';
import { NOMBRES_ENCABEZADOS } from './constantes.mjs';

export const RUTA_ENCABEZADOS = new URL('../sitio/_headers', import.meta.url);

const LINEA = /^ {2}([A-Za-z][A-Za-z0-9-]*): ([\x21-\x7e](?:[\x20-\x7e]*[\x21-\x7e])?)$/;

/**
 * Analiza el texto: un solo bloque `/*`, nombres de la lista cerrada, sin repetir, todos presentes.
 * @param {string} texto
 * @returns {Readonly<Record<string, string>>} nombre canónico -> valor
 */
export function analizarEncabezados(texto) {
  const lineas = texto.endsWith('\n') ? texto.slice(0, -1).split('\n') : texto.split('\n');
  if (lineas[0] !== '/*') throw new Error('_headers: se espera un solo bloque /*');
  const canonicos = new Map(NOMBRES_ENCABEZADOS.map((n) => [n.toLowerCase(), n]));
  const resultado = {};
  for (const linea of lineas.slice(1)) {
    const m = LINEA.exec(linea);
    const nombre = m === null ? undefined : canonicos.get(m[1].toLowerCase());
    if (m === null || nombre === undefined) throw new Error('_headers: línea no admitida');
    if (Object.hasOwn(resultado, nombre)) throw new Error('_headers: encabezado repetido');
    resultado[nombre] = m[2];
  }
  if (NOMBRES_ENCABEZADOS.some((n) => !Object.hasOwn(resultado, n))) throw new Error('_headers: falta un encabezado');
  return Object.freeze(resultado);
}

/** @param {string | URL} ruta */
export async function cargarEncabezados(ruta = RUTA_ENCABEZADOS) {
  return analizarEncabezados(await readFile(ruta, 'utf8'));
}
