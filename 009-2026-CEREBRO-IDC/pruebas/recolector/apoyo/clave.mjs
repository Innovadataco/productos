// Planta la clave de union (inventada) en una carpeta de estado, para que un sesiones.json escrito a mano no se descarte por clave nueva.
import fs from 'node:fs';
import path from 'node:path';

export const CLAVE_PRUEBA = 'ab'.repeat(32);

/** @param {string} dir carpeta de estado (modo 700) */
export function plantarClave(dir) {
  fs.writeFileSync(path.join(dir, 'clave-union'), `${CLAVE_PRUEBA}\n`, { mode: 0o600 });
}
