/** Programas falsos (avisos, node) que las pruebas generan en temporales. */
import fs from 'node:fs/promises';

/**
 * Escribe un script ejecutable (modo 755).
 * @param {string} ruta
 * @param {string} contenido
 * @returns {Promise<void>}
 */
export async function escribirEjecutable(ruta, contenido) {
  await fs.writeFile(ruta, contenido, { mode: 0o755 });
  await fs.chmod(ruta, 0o755);
}
