// @ts-check
/**
 * Carga una copia mutada de un modulo de `sitio/app/` para probar que una prueba muerde. Las importaciones
 * relativas del modulo apuntan a los archivos reales; la copia vive en una carpeta temporal y se borra.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const APP = fileURLToPath(new URL('../../sitio/app/', import.meta.url));
const APP_URL = pathToFileURL(APP);

/**
 * @param {string} modulo nombre del archivo en `sitio/app/`
 * @param {ReadonlyArray<readonly [string, string]>} cambios pares [texto exacto a reemplazar, texto nuevo]; cada uno debe existir una vez
 * @returns {Promise<any>} el espacio de nombres del modulo mutado
 */
export async function cargarMutado(modulo, cambios) {
  let fuente = readFileSync(join(APP, modulo), 'utf8');
  for (const [de, a] of cambios) {
    if (fuente.split(de).length !== 2) throw new Error(`la mutacion no encuentra exactamente una vez: ${de}`);
    fuente = fuente.replace(de, () => a);
  }
  fuente = fuente.replace(/from '(\.{1,2}\/[\w\-./]+\.mjs)'/g, (_m, relativa) => `from '${new URL(relativa, APP_URL).href}'`);
  const carpeta = mkdtempSync(join(tmpdir(), 'mutante-'));
  try {
    const ruta = join(carpeta, modulo);
    writeFileSync(ruta, fuente);
    return await import(pathToFileURL(ruta).href);
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
}
