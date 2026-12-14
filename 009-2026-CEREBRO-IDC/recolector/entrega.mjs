/**
 * Paso 4 de la compuerta: escribe SOLO `foto.json` (modo 600) en la carpeta de
 * entrega, que es la que sirve el tunel y tambien trae la pagina. Primero a un
 * temporal de la misma carpeta (`.foto.json.tmp-<pid>`), con `fsync`; se relee
 * y se compara su sha256 con el de los bytes esperados; solo entonces `rename`
 * y `fsync` de la carpeta. El sha256 se revisa por dentro: no hay `foto.sha256`.
 * Nunca toca otro archivo de la carpeta, no sigue enlaces y no exige que este
 * vacia.
 */
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { constants } from 'node:fs';
import path from 'node:path';
import { ok, falla } from './resultado.mjs';

const MODO_FOTO = 0o600;
const NOMBRE_FOTO = 'foto.json';
const SIN_ESCRITURA_AJENA = 0o022;
const TEMPORAL_PROPIO = /^\.foto\.json\.tmp-[A-Za-z0-9]+$/;
const BANDERAS_LECTURA = constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW;

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

/**
 * @param {unknown} dir
 * @param {number} uid usuario que debe ser el dueno
 * @returns {Promise<boolean>} absoluta, carpeta real (no enlace), del usuario y sin escritura para grupo ni otros
 */
async function carpetaValida(dir, uid) {
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) return false;
  const st = await fs.lstat(dir).catch(() => null);
  return st !== null && st.isDirectory() && st.uid === uid && (st.mode & SIN_ESCRITURA_AJENA) === 0;
}

/**
 * @param {string} ruta
 * @returns {Promise<boolean>} `foto.json` no existe o es un archivo regular (un enlace u otra cosa no se toca)
 */
async function destinoUsable(ruta) {
  const st = await fs.lstat(ruta).catch((err) => (err?.code === 'ENOENT' ? undefined : null));
  return st === undefined || (st !== null && st.isFile());
}

/**
 * Borra los `.foto.json.tmp-*` que dejo una corrida que murio a medias: solo
 * archivos regulares, nunca enlaces ni otros nombres. Se llama con el candado
 * ya tomado, asi que no hay otra corrida viva.
 * @param {string} dir
 * @returns {Promise<void>}
 */
async function limpiarTemporales(dir) {
  const nombres = await fs.readdir(dir).catch(() => []);
  for (const nombre of nombres.filter((n) => TEMPORAL_PROPIO.test(n))) {
    const ruta = path.join(dir, nombre);
    const st = await fs.lstat(ruta).catch(() => null);
    if (st?.isFile()) await fs.rm(ruta, { force: true }).catch(() => {});
  }
}

/**
 * Lee un archivo regular sin seguir enlaces.
 * @param {string} ruta
 * @returns {Promise<Buffer>}
 */
export async function releerArchivo(ruta) {
  const m = await fs.open(ruta, BANDERAS_LECTURA);
  try {
    return await m.readFile();
  } finally {
    await m.close();
  }
}

/**
 * Escribe los bytes en un temporal nuevo, ya con su modo, sincronizado.
 * @returns {Promise<boolean>}
 */
async function escribirTemporal(temporal, bytes) {
  let m;
  try {
    m = await fs.open(temporal, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, MODO_FOTO);
    await m.chmod(MODO_FOTO);
    await m.writeFile(bytes);
    await m.sync();
    return true;
  } catch {
    return false;
  } finally {
    await m?.close().catch(() => {});
  }
}

/**
 * `fsync` de la carpeta: el rename queda en disco.
 * @param {string} dir
 * @returns {Promise<void>}
 */
async function sincronizarCarpeta(dir) {
  const m = await fs.open(dir, constants.O_RDONLY | constants.O_DIRECTORY);
  try {
    await m.sync();
  } finally {
    await m.close();
  }
}

/**
 * @param {string} temporal
 * @param {Buffer} bytes
 * @param {(ruta: string) => Promise<Buffer>} releer
 * @returns {Promise<boolean>} lo escrito en disco es exactamente lo esperado
 */
async function cuadra(temporal, bytes, releer) {
  try {
    const leido = await releer(temporal);
    return Buffer.isBuffer(leido) && sha256(leido) === sha256(bytes);
  } catch {
    return false;
  }
}

/**
 * @param {{
 *   dir: string, bytes: Buffer, renombrar?: (de: string, a: string) => Promise<void>,
 *   sincronizar?: (dir: string) => Promise<void>, uid?: number,
 *   releer?: (ruta: string) => Promise<Buffer>
 * }} datos
 * @returns {Promise<Readonly<{ok: true, valor: true}|{ok: false, codigo: 'ENTREGA'}>>}
 */
export async function entregar({
  dir, bytes, renombrar = fs.rename, sincronizar = sincronizarCarpeta, uid = process.getuid(), releer = releerArchivo,
}) {
  if (!(await carpetaValida(dir, uid)) || !Buffer.isBuffer(bytes) || bytes.length === 0) return falla('ENTREGA');
  const destino = path.join(dir, NOMBRE_FOTO);
  if (!(await destinoUsable(destino))) return falla('ENTREGA');
  await limpiarTemporales(dir);
  const temporal = path.join(dir, `.${NOMBRE_FOTO}.tmp-${process.pid}`);
  const descartar = () => fs.rm(temporal, { force: true }).catch(() => {});
  if (!(await escribirTemporal(temporal, bytes))) {
    await descartar();
    return falla('ENTREGA');
  }
  if (!(await cuadra(temporal, bytes, releer))) {
    await descartar();
    return falla('ENTREGA');
  }
  try {
    await renombrar(temporal, destino);
  } catch {
    await descartar();
    return falla('ENTREGA');
  }
  try {
    await sincronizar(dir);
  } catch {
    return falla('ENTREGA');
  }
  return ok(true);
}
