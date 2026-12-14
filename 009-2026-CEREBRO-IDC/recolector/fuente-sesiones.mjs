/**
 * Fuente sesiones de desarrollo (ESPECIFICACION §3). Dos lecturas:
 * 1) `sesiones.log`: lineas `<fecha> <hora> ROL <id> <clave>`; la clave ya es la
 *    del rol y se compara con la lista cerrada, sin normalizar.
 * 2) la lista de transcripciones `<proyectos>/<carpeta>/*.jsonl` recientes (`listarRecientes`); su
 *    contenido lo lee `sesiones-incremental.mjs`.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { abrirRegular } from './lectura.mjs';
import { ROLES, TOPE_SESIONES_LOG_BYTES } from './constantes.mjs';
import { ok, falla } from './resultado.mjs';

const RE_ROL = /^[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2} ROL ([A-Za-z0-9_-]{1,64}) ([a-z_]{1,32})$/;
const MAXIMO_CARPETAS = 2000;
const MAXIMO_ARCHIVOS = 5000;

/**
 * Cola del archivo (hasta el tope), sin seguir enlaces.
 * @param {unknown} archivo
 * @returns {Promise<string|null>}
 */
async function leerCola(archivo) {
  const abierto = await abrirRegular(archivo);
  if (!abierto.ok) return null;
  const { manejador: m, st } = abierto.valor;
  try {
    const largo = Math.min(st.size, TOPE_SESIONES_LOG_BYTES);
    const buffer = Buffer.alloc(largo);
    const { bytesRead } = await m.read(buffer, 0, largo, st.size - largo);
    const texto = buffer.subarray(0, bytesRead).toString('utf8');
    if (st.size <= TOPE_SESIONES_LOG_BYTES) return texto;
    const corte = texto.indexOf('\n');
    return corte === -1 ? '' : texto.slice(corte + 1);
  } catch {
    return null;
  } finally {
    await m.close().catch(() => {});
  }
}

/**
 * Sesiones con rol segun `sesiones.log`; por sesion manda su ultima linea valida.
 * @param {{archivo: string}} opciones
 */
export async function leerRolesSesion({ archivo } = {}) {
  const texto = await leerCola(archivo);
  if (texto === null) return falla('FUENTE');
  const porId = new Map();
  for (const crudo of texto.split('\n')) {
    const m = RE_ROL.exec(crudo.endsWith('\r') ? crudo.slice(0, -1) : crudo);
    if (m && ROLES.includes(m[2])) porId.set(m[1], m[2]);
  }
  return ok([...porId].map(([id, rol]) => ({ id, rol })));
}

/**
 * Archivos `*.jsonl` de primer nivel, modificados dentro de la ventana, del mas reciente al mas antiguo,
 * hasta `maximoArchivos`.
 * @param {{proyectos: unknown, ahoraMs: number, ventanaMs: number, maximoArchivos?: number}} datos
 * @returns {Promise<string[]|null>} `null` si `proyectos` no es una ruta absoluta o no se puede listar
 */
export async function listarRecientes({
  proyectos, ahoraMs, ventanaMs, maximoArchivos = MAXIMO_ARCHIVOS,
}) {
  if (typeof proyectos !== 'string' || !path.isAbsolute(proyectos)) return null;
  let carpetas;
  try {
    carpetas = (await fs.readdir(proyectos, { withFileTypes: true })).filter((e) => e.isDirectory());
  } catch {
    return null;
  }
  const recientes = [];
  for (const carpeta of carpetas.slice(0, MAXIMO_CARPETAS)) {
    const dir = path.join(proyectos, carpeta.name);
    const entradas = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of entradas.filter((x) => x.isFile() && x.name.endsWith('.jsonl'))) {
      const archivo = path.join(dir, e.name);
      const st = await fs.lstat(archivo).catch(() => null);
      if (st?.isFile() && st.mtimeMs >= ahoraMs - ventanaMs) recientes.push({ archivo, mtimeMs: st.mtimeMs });
    }
  }
  return recientes.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, maximoArchivos).map((r) => r.archivo);
}
