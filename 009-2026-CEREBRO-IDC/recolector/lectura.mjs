/**
 * Apertura segura de archivos de fuente y de estado: `O_RDONLY | O_NONBLOCK |
 * O_NOFOLLOW` y `isFile()` sobre el descriptor ya abierto. Un FIFO plantado en
 * lugar del archivo no bloquea el `open` (por `O_NONBLOCK`) y se rechaza por no
 * ser un archivo regular; un enlace no se sigue. No hay carrera entre comprobar
 * y abrir: la comprobacion es sobre lo que se abrio.
 */
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { falla } from './resultado.mjs';

const BANDERAS = constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW;

/**
 * El que llama cierra el manejador.
 * @param {unknown} ruta absoluta
 * @returns {Promise<Readonly<{ok: true, valor: {manejador: import('node:fs/promises').FileHandle, st: import('node:fs').Stats}}|{ok: false, codigo: 'AUSENTE'|'ILEGIBLE'}>>}
 */
export async function abrirRegular(ruta) {
  if (typeof ruta !== 'string' || !path.isAbsolute(ruta)) return falla('ILEGIBLE');
  let manejador;
  try {
    manejador = await fs.open(ruta, BANDERAS);
    const st = await manejador.stat();
    if (st.isFile()) return Object.freeze({ ok: true, valor: { manejador, st } });
    await manejador.close();
    return falla('ILEGIBLE');
  } catch (err) {
    await manejador?.close().catch(() => {});
    return falla(err?.code === 'ENOENT' ? 'AUSENTE' : 'ILEGIBLE');
  }
}
