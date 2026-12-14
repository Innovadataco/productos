/**
 * Carpetas temporales para las pruebas. Todo lo que una prueba escribe va aqui,
 * nunca dentro del clon, y se borra al terminar.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/** @returns {Promise<string>} raiz real del temporal del sistema */
async function raizTemporal() {
  return fs.realpath(os.tmpdir());
}

/**
 * Crea una carpeta nueva y vacia dentro del temporal del sistema.
 * @param {string} [prefijo]
 * @returns {Promise<string>} ruta absoluta (real)
 */
export async function crearTemporal(prefijo = 'recol-') {
  const raiz = await raizTemporal();
  return fs.realpath(await fs.mkdtemp(path.join(raiz, prefijo)));
}

/**
 * Borra una carpeta, solo si esta dentro del temporal del sistema.
 * @param {string} ruta
 * @returns {Promise<void>}
 */
export async function borrar(ruta) {
  const raiz = await raizTemporal();
  if (typeof ruta !== 'string' || ruta === '' || !path.isAbsolute(ruta)) {
    throw new Error('ruta no permitida');
  }
  const limpia = path.resolve(ruta);
  if (!limpia.startsWith(raiz + path.sep)) throw new Error('ruta fuera del temporal');
  await fs.chmod(limpia, 0o700).catch(() => {});
  await fs.rm(limpia, { recursive: true, force: true });
}

/**
 * Corre `fn` con una carpeta temporal y la borra siempre.
 * @template T
 * @param {(dir: string) => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function conTemporal(fn) {
  const dir = await crearTemporal();
  try {
    return await fn(dir);
  } finally {
    await borrar(dir);
  }
}
