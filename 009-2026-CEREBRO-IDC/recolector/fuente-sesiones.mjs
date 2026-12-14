/**
 * Fuente sesiones de desarrollo (ESPECIFICACION §3). Dos lecturas:
 * 1) `sesiones.log`: lineas `<fecha> <hora> ROL <id> <clave>`; la clave ya es la
 *    del rol y se compara con la lista cerrada, sin normalizar.
 * 2) transcripciones `<proyectos>/<carpeta>/*.jsonl`. `leerActividad` toma de cada linea solo
 *    `{timestamp, type, sessionId}`; `leerContenido` (cerebro-2) toma ademas lo ultimo que hizo
 *    cada rol y los mensajes entre sesiones, con el mismo lector que usa el residente
 *    (`sesiones-incremental.mjs`).
 */
import fs from 'node:fs/promises';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { abrirRegular } from './lectura.mjs';
import {
  ROLES, TOPE_SESIONES_LOG_BYTES, VENTANA_TRANSCRIPCION_MS, VENTANA_EVENTOS_MS,
} from './constantes.mjs';
import { ok, falla } from './resultado.mjs';
import { estadoInicial, leerArchivos, contenidoDe } from './sesiones-incremental.mjs';

const RE_ROL = /^[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2} ROL ([A-Za-z0-9_-]{1,64}) ([a-z_]{1,32})$/;
const RE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const RE_ISO = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z$/;
const TIPOS_ACTIVIDAD = new Set(['user', 'assistant']);
const TOLERANCIA_FUTURO_MS = 5 * 60 * 1000;
const MAXIMO_LINEA = 8 * 1024 * 1024;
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
 * De una linea JSONL, solo lo que cuenta como actividad; el resto se descarta.
 * @param {string} crudo
 * @param {number} ahoraMs
 * @returns {{id: string, ms: number}|null}
 */
function leerEvento(crudo, ahoraMs) {
  if (crudo.length === 0 || crudo.length > MAXIMO_LINEA) return null;
  let objeto;
  try {
    objeto = JSON.parse(crudo);
  } catch {
    return null;
  }
  if (objeto === null || typeof objeto !== 'object' || Array.isArray(objeto)) return null;
  const { type, timestamp, sessionId } = objeto;
  if (!TIPOS_ACTIVIDAD.has(type)) return null;
  if (typeof sessionId !== 'string' || !RE_ID.test(sessionId)) return null;
  if (typeof timestamp !== 'string' || !RE_ISO.test(timestamp)) return null;
  const ms = Date.parse(timestamp);
  if (!Number.isFinite(ms) || ms > ahoraMs + TOLERANCIA_FUTURO_MS) return null;
  return { id: sessionId, ms };
}

/**
 * Ultima actividad por sesion dentro de un archivo, en flujo.
 * @param {string} archivo
 * @param {Map<string, string>} roles id -> rol
 * @param {number} ahoraMs
 * @param {Record<string, number>} acumulado rol -> ms (se actualiza)
 * @returns {Promise<boolean>} `false` si el archivo no se pudo leer
 */
export async function leerTranscripcion(archivo, roles, ahoraMs, acumulado) {
  const abierto = await abrirRegular(archivo);
  if (!abierto.ok) return false;
  const { manejador } = abierto.valor;
  const flujo = manejador.createReadStream({ encoding: 'utf8' });
  const lineas = createInterface({ input: flujo, crlfDelay: Infinity });
  try {
    for await (const crudo of lineas) {
      const e = leerEvento(crudo, ahoraMs);
      const rol = e ? roles.get(e.id) : undefined;
      if (rol !== undefined && e.ms > (acumulado[rol] ?? 0)) acumulado[rol] = e.ms;
    }
    return true;
  } catch {
    return false;
  } finally {
    lineas.close();
    flujo.destroy();
    await manejador.close().catch(() => {});
  }
}

/**
 * Archivos `*.jsonl` de primer nivel, modificados dentro de la ventana, del mas
 * reciente al mas antiguo.
 * @param {string} proyectos
 * @param {number} ahoraMs
 * @param {number} [ventanaMs]
 * @returns {Promise<string[]|null>} `null` si no se puede listar `proyectos`
 */
async function listarRecientes(proyectos, ahoraMs, ventanaMs = VENTANA_TRANSCRIPCION_MS) {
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
  return recientes.sort((a, b) => b.mtimeMs - a.mtimeMs).map((r) => r.archivo);
}

/**
 * Ultima actividad (ms) de cada rol con sesion. Si fallan todas las lecturas, o
 * mas de la mitad, es FUENTE: no se publica una foto con roles "en pausa" por un
 * problema de permisos.
 * @param {{proyectos: string, sesiones: Array<{id: string, rol: string}>, ahoraMs: number, maximoArchivos?: number}} opciones
 */
export async function leerActividad({ proyectos, sesiones, ahoraMs, maximoArchivos = MAXIMO_ARCHIVOS } = {}) {
  if (typeof proyectos !== 'string' || !path.isAbsolute(proyectos)) return falla('FUENTE');
  const listados = await listarRecientes(proyectos, ahoraMs);
  if (listados === null) return falla('FUENTE');
  const archivos = listados.slice(0, maximoArchivos);
  const roles = new Map((Array.isArray(sesiones) ? sesiones : []).map((s) => [s.id, s.rol]));
  const acumulado = {};
  let fallidas = 0;
  for (const archivo of archivos) {
    if (!(await leerTranscripcion(archivo, roles, ahoraMs, acumulado))) fallidas += 1;
  }
  return fallidas * 2 > archivos.length ? falla('FUENTE') : ok(acumulado);
}

/**
 * Actividad, ultima accion de cada rol y mensajes entre sesiones de las ultimas 24 h. Misma regla de
 * falla que `leerActividad`: si fallan mas de la mitad de las lecturas, es FUENTE.
 * @param {{proyectos: string, sesiones: Array<{id: string, rol: string}>, ahoraMs: number, maximoArchivos?: number}} opciones
 */
export async function leerContenido({ proyectos, sesiones, ahoraMs, maximoArchivos = MAXIMO_ARCHIVOS } = {}) {
  if (typeof proyectos !== 'string' || !path.isAbsolute(proyectos)) return falla('FUENTE');
  const listados = await listarRecientes(proyectos, ahoraMs, VENTANA_EVENTOS_MS);
  if (listados === null) return falla('FUENTE');
  const archivos = listados.slice(0, maximoArchivos);
  const roles = new Map((Array.isArray(sesiones) ? sesiones : []).map((s) => [s.id, s.rol]));
  const leido = await leerArchivos({ estado: estadoInicial(), archivos, roles, ahoraMs });
  return leido.fallidas * 2 > archivos.length ? falla('FUENTE') : ok(contenidoDe(leido.estado, { roles, ahoraMs }));
}
