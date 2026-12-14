// Lectura de un archivo regular dentro de la raíz, sin seguir enlaces ni salir de ella.
import { lstat, open, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { isAbsolute, join, sep } from 'node:path';
import { TOPE_ARCHIVO } from './constantes.mjs';

const AUSENTE = new Set(['ENOENT', 'ENOTDIR', 'ELOOP', 'ENAMETOOLONG']);
const ABRIR_SIN_ENLACES = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

/** Valida la raíz: absoluta, carpeta existente y no enlace. Devuelve su realpath. */
export async function resolverRaiz(raiz) {
  if (typeof raiz !== 'string' || !isAbsolute(raiz)) throw new Error('raíz inválida');
  const st = await lstat(raiz);
  if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('raíz inválida');
  return realpath(raiz);
}

/** Recorre el camino con lstat: ningún componente enlace, intermedios carpetas, el último archivo. */
async function verificarCamino(raizReal, segmentos) {
  let actual = raizReal;
  for (const [i, segmento] of segmentos.entries()) {
    actual = join(actual, segmento);
    const st = await lstat(actual);
    const esUltimo = i === segmentos.length - 1;
    if (st.isSymbolicLink() || (esUltimo ? !st.isFile() : !st.isDirectory())) return null;
  }
  return actual;
}

/** Abre sin seguir enlaces ni bloquear (FIFO), exige archivo regular de un solo enlace duro dentro del tope y lo lee completo del descriptor. */
async function leerDescriptor(ruta, tope) {
  const fh = await open(ruta, ABRIR_SIN_ENLACES);
  try {
    const st = await fh.stat();
    if (!st.isFile() || st.nlink > 1 || st.size > tope) return null;
    const buffer = Buffer.alloc(st.size);
    const { bytesRead } = await fh.read(buffer, 0, st.size, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

/**
 * @param {string} raizReal realpath de la raíz
 * @param {readonly string[]} segmentos
 * @param {number} [tope] bytes máximos del archivo (por omisión, `TOPE_ARCHIVO`)
 * @returns {Promise<Buffer | null>} null = no encontrado; lanza ante un error de lectura real
 */
export async function leerArchivo(raizReal, segmentos, tope = TOPE_ARCHIVO) {
  try {
    const ruta = await verificarCamino(raizReal, segmentos);
    if (ruta === null) return null;
    if (!(await realpath(ruta)).startsWith(raizReal + sep)) return null;
    return await leerDescriptor(ruta, tope);
  } catch (error) {
    if (AUSENTE.has(error?.code)) return null;
    throw error;
  }
}
