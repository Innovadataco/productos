/**
 * Escritura atomica de un archivo dentro de una carpeta ya validada: temporal
 * con nombre al azar (`O_CREAT|O_EXCL|O_NOFOLLOW`), modo fijado con `fchmod`,
 * `fsync` y `rename` sobre el destino. Ante cualquier falla borra el temporal y
 * deja intacto el destino anterior. Lo usan el estado y la entrega. La entrega
 * separa los dos tiempos (preparar y confirmar) para tener listos los dos
 * archivos antes de renombrar el primero.
 */
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { ok, falla } from './resultado.mjs';

const NOMBRE_VALIDO = /^[A-Za-z0-9._-]{1,64}$/;

/**
 * Borra un temporal; nunca falla.
 * @param {string} temporal
 * @returns {Promise<void>}
 */
export async function descartarTemporal(temporal) {
  await fs.rm(temporal, { force: true }).catch(() => {});
}

/**
 * Escribe el contenido en un temporal nuevo, ya con su modo, sincronizado.
 * @param {{dir: string, nombre: string, contenido: string|Uint8Array, modo: number}} datos
 * @returns {Promise<Readonly<{ok: true, valor: {temporal: string, destino: string}}|{ok: false, codigo: string}>>} codigo `ESCRITURA`
 */
export async function prepararTemporal({ dir, nombre, contenido, modo }) {
  if (!NOMBRE_VALIDO.test(nombre)) return falla('ESCRITURA');
  const temporal = path.join(dir, `.${nombre}.tmp-${crypto.randomBytes(8).toString('hex')}`);
  let manejador;
  try {
    manejador = await fs.open(temporal, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, modo);
    await manejador.chmod(modo);
    await manejador.writeFile(contenido);
    await manejador.sync();
    await manejador.close();
    manejador = undefined;
    return ok({ temporal, destino: path.join(dir, nombre) });
  } catch {
    await manejador?.close().catch(() => {});
    await descartarTemporal(temporal);
    return falla('ESCRITURA');
  }
}

/**
 * Renombra el temporal sobre su destino; si falla, borra el temporal.
 * @param {{temporal: string, destino: string}} listo
 * @param {(de: string, a: string) => Promise<void>} [renombrar]
 * @returns {Promise<Readonly<{ok: true, valor: true}|{ok: false, codigo: string}>>}
 */
export async function confirmarTemporal({ temporal, destino }, renombrar = fs.rename) {
  try {
    await renombrar(temporal, destino);
    return ok(true);
  } catch {
    await descartarTemporal(temporal);
    return falla('ESCRITURA');
  }
}

/**
 * @param {{
 *   dir: string, nombre: string, contenido: string|Uint8Array, modo: number,
 *   renombrar?: (de: string, a: string) => Promise<void>
 * }} datos
 * @returns {Promise<Readonly<{ok: true, valor: true}|{ok: false, codigo: string}>>} codigo `ESCRITURA`
 */
export async function escribirAtomico({ renombrar, ...datos }) {
  const preparado = await prepararTemporal(datos);
  return preparado.ok ? confirmarTemporal(preparado.valor, renombrar) : preparado;
}
