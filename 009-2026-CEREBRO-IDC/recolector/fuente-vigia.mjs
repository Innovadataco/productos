/**
 * Fuente salud de los productos: el estado del vigia (ESPECIFICACION §3). Se
 * abren exactamente cuatro archivos por nombre; la carpeta nunca se lista y
 * `Pruebas-Inversiones` no se lee.
 */
import path from 'node:path';
import { abrirRegular } from './lectura.mjs';
import { ok, falla } from './resultado.mjs';

/** Archivo del vigia -> producto. Lista cerrada. */
const ARCHIVOS = Object.freeze([
  ['PI', 'pi'], ['BI', 'bi'], ['piweb', 'piweb'], ['Inversiones', 'inversiones'],
]);
const RE_NUMERO = /^[0-9]{1,3}\n?$/;
const MAXIMO_BYTES = 8;

/**
 * @param {string} ruta
 * @returns {Promise<number|null>} el numero, o `null` si no es un numero valido
 */
async function leerNumero(ruta) {
  const abierto = await abrirRegular(ruta);
  if (!abierto.ok) return null;
  const { manejador, st } = abierto.valor;
  try {
    if (st.size > MAXIMO_BYTES) return null;
    const texto = await manejador.readFile({ encoding: 'utf8' });
    return RE_NUMERO.test(texto) ? Number(texto) : null;
  } catch {
    return null;
  } finally {
    await manejador.close().catch(() => {});
  }
}

/**
 * @param {{carpeta: string}} opciones
 */
export async function leerVigia({ carpeta } = {}) {
  if (typeof carpeta !== 'string' || !path.isAbsolute(carpeta)) return falla('FUENTE');
  const valores = {};
  for (const [archivo, producto] of ARCHIVOS) {
    const n = await leerNumero(path.join(carpeta, archivo));
    if (n === null) return falla('FUENTE');
    valores[producto] = n;
  }
  return ok(valores);
}
