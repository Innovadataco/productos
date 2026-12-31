/**
 * Fuente de despliegues de Cerebro: cada subcarpeta de `--ejecutables` cuyo nombre son 12 hex en
 * minuscula es un despliegue y su hora es el birthtime de la carpeta (si el sistema de archivos no lo
 * da, el mtime, y se deja dicho en el log). El plist de la web (`--plist-web`) se lee con
 * `plutil -convert json -o -` por `execFile`, sin shell, y de el SOLO se mira `ProgramArguments`: la
 * ruta `.../ejecutable/<sha12>/...` marca ese sha como EN PRODUCCION. Nunca falla: una carpeta o un plist
 * que no se pueden leer dejan una linea en el log, sin rutas, y la corrida sigue. Los 10 mas recientes.
 *
 * DESPLIEGUE ACTIVO (`leerDespliegueActivo`, solo para la ETAPA de [009]; los eventos y la foto no lo usan): la carpeta que el plist del recolector
 * (`NOMBRE_PLIST_RECOLECTOR`, dentro de la carpeta de `--launchd`) tiene en ProgramArguments (`.../ejecutable/<sha12>/...`), leido con el `leerPlist` de
 * arriba, y NO la mas nueva (un build sin activar o un rollback la desviarian). Su hora se pide aparte (lstat, birthtime o mtime) y no depende del tope de
 * `MAXIMO_DESPLIEGUES`: tras un rollback la activa puede no estar entre las 10. Sin `--launchd` o sin `--ejecutables`, un plist ilegible o sin sha12, una
 * carpeta que no existe (o que no es carpeta) o sin hora legible: SIN dato (`valor: null`), nunca la mas nueva. `crearLectorDespliegueActivo` guarda el
 * resultado `ACTIVO_CACHE_MS` (un latido menos su tolerancia: el residente corre cada pocos segundos y plutil no debe lanzarse en cada una).
 * Forma del evento: `esquema.mjs` (DESPLIEGUE: repo y producto `cerebro`, sin de, para, cantidad ni detalle).
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile as ejecutarProceso } from 'node:child_process';
import { ok } from './resultado.mjs';
import { leerPlistJson, RUTA_PLUTIL } from './plist.mjs';
import { LATIDO_FOTO_MS, TOLERANCIA_LATIDO_MS } from './constantes.mjs';

export { RUTA_PLUTIL };

/** El `execFile` real: con este modulo y `git.mjs` son los unicos que importan `child_process`; el resto lo recibe inyectado. */
export const EXEC_REAL = ejecutarProceso;

export const MAXIMO_DESPLIEGUES = 10;
/** El plist del recolector (en la carpeta de `--launchd`): el nombre es una constante del codigo, no una opcion ni una clave de plist. */
export const NOMBRE_PLIST_RECOLECTOR = 'com.idc.cerebro-recolector.plist';
const PRODUCTO_ACTIVO = 'cerebro';
/** Cuanto vive la lectura del activo: un latido menos la tolerancia del residente, para que la corrida del latido (que puede llegar `TOLERANCIA_LATIDO_MS` antes) ya relea. */
export const ACTIVO_CACHE_MS = LATIDO_FOTO_MS - TOLERANCIA_LATIDO_MS;
const SIN_ACTIVO = ok(null);
const AVISO_ACTIVO_PLIST = 'despliegue activo: el plist del recolector no se pudo leer';
const AVISO_ACTIVO_SIN_SHA = 'despliegue activo: el plist del recolector no trae la carpeta del ejecutable';
const AVISO_ACTIVO_CARPETA = 'despliegue activo: la carpeta activa no se pudo leer';
const AVISO_ACTIVO_MTIME = 'despliegue activo: sin birthtime, se usa el mtime';
const RE_SHA12 = /^[0-9a-f]{12}$/;
const RE_RUTA_EJECUTABLE = /\/ejecutable\/([0-9a-f]{12})(?:\/|$)/;
const MARCA_PRODUCCION = ' · EN PRODUCCIÓN';

/**
 * El sha12 de produccion segun el plist: la primera cadena de `ProgramArguments` con `/ejecutable/<sha12>`.
 * `rutaPlutil` es SOLO para pruebas: existe unicamente como argumento de la funcion (nunca por linea de
 * comandos, entorno, config ni plist) y debe ser una ruta absoluta; si no, `{ ok: false }` sin ejecutar nada.
 * @param {{ruta: string, execFile?: Function, rutaPlutil?: string}} datos
 * @returns {Promise<{ok: true, valor: string|null}|{ok: false}>} `valor` es `null` si ningun argumento lo trae
 */
export async function leerPlist({ ruta, execFile = ejecutarProceso, rutaPlutil = RUTA_PLUTIL }) {
  const leido = await leerPlistJson({ ruta, execFile, rutaPlutil });
  if (!leido.ok) return { ok: false };
  const plist = leido.valor;
  const argumentos = Array.isArray(plist.ProgramArguments) ? plist.ProgramArguments : [];
  for (const a of argumentos) {
    const m = typeof a === 'string' ? RE_RUTA_EJECUTABLE.exec(a) : null;
    if (m !== null) return { ok: true, valor: m[1] };
  }
  return { ok: true, valor: null };
}

/** @returns {Promise<string[]|null>} nombres de las subcarpetas de 12 hex; `null` si no se puede listar */
async function listarCarpetas(ejecutables) {
  try {
    const entradas = await fs.readdir(ejecutables, { withFileTypes: true });
    return entradas.filter((e) => e.isDirectory() && RE_SHA12.test(e.name)).map((e) => e.name);
  } catch {
    return null;
  }
}

/** Hora de la carpeta: el birthtime, o el mtime si el sistema no lo da. `null` si no se puede leer. */
async function horaDe(ruta, estadisticas, avisos) {
  try {
    const st = await estadisticas(ruta);
    if (Number.isFinite(st.birthtimeMs) && st.birthtimeMs > 0) return Math.floor(st.birthtimeMs);
    avisos.sinBirthtime = true;
    return Number.isFinite(st.mtimeMs) && st.mtimeMs > 0 ? Math.floor(st.mtimeMs) : null;
  } catch {
    return null;
  }
}

/**
 * @param {{
 *   ejecutables: string, plistWeb: string, estadisticas?: (ruta: string) => Promise<{birthtimeMs: number, mtimeMs: number}>,
 *   execFile?: Function, registrar?: (linea: string) => void, rutaPlutil?: string (solo pruebas, ver `leerPlist`)
 * }} datos
 * @returns {Promise<Readonly<{ok: true, valor: object[]}>>} eventos DESPLIEGUE internos (con `ms`), del mas nuevo al mas viejo
 */
export async function leerDespliegues({
  ejecutables, plistWeb, estadisticas = (ruta) => fs.lstat(ruta), execFile = ejecutarProceso, registrar = () => {}, rutaPlutil = RUTA_PLUTIL,
}) {
  const nombres = await listarCarpetas(ejecutables);
  if (nombres === null) {
    registrar('despliegues: la carpeta de ejecutables no se pudo leer');
    return ok([]);
  }
  const avisos = { sinBirthtime: false };
  const carpetas = [];
  for (const nombre of nombres) {
    const ms = await horaDe(path.join(ejecutables, nombre), estadisticas, avisos);
    if (ms !== null) carpetas.push({ nombre, ms });
  }
  if (avisos.sinBirthtime) registrar('despliegues: sin birthtime, se usa el mtime');
  const recientes = carpetas.sort((a, b) => b.ms - a.ms || (a.nombre < b.nombre ? -1 : 1)).slice(0, MAXIMO_DESPLIEGUES);
  const plist = await leerPlist({ ruta: plistWeb, execFile, rutaPlutil });
  if (!plist.ok) registrar('despliegues: el plist de la web no se pudo leer, ninguno queda EN PRODUCCION');
  const enProduccion = plist.ok ? plist.valor : null;
  return ok(recientes.map(({ nombre, ms }) => ({
    tipo: 'DESPLIEGUE', ms, de: null, para: null, repo: 'cerebro', producto: 'cerebro', cantidad: null,
    texto: nombre === enProduccion ? `${nombre}${MARCA_PRODUCCION}` : nombre, detalle: null,
  })));
}

const esRutaAbsoluta = (v) => typeof v === 'string' && path.isAbsolute(v);

/**
 * El despliegue ACTIVO de [009]: la carpeta `<ejecutables>/<sha12>` que nombra el plist del recolector, con la hora de ESA carpeta.
 * `rutaPlutil` es SOLO para pruebas (ver `leerPlist`). Nunca falla ni lanza por una fuente: todo lo que no se puede leer es `valor: null` y una linea fija de log, sin rutas ni shas.
 * @param {{
 *   launchd?: string|null, ejecutables?: string|null, estadisticas?: (ruta: string) => Promise<{birthtimeMs: number, mtimeMs: number}>,
 *   execFile?: Function, registrar?: (linea: string) => void, rutaPlutil?: string
 * }} datos
 * @returns {Promise<Readonly<{ok: true, valor: {ms: number, producto: 'cerebro', sha12: string}|null}>>}
 */
export async function leerDespliegueActivo({
  launchd, ejecutables, estadisticas = (ruta) => fs.lstat(ruta), execFile = ejecutarProceso, registrar = () => {}, rutaPlutil = RUTA_PLUTIL,
}) {
  if (!esRutaAbsoluta(launchd) || !esRutaAbsoluta(ejecutables)) return SIN_ACTIVO;
  const plist = await leerPlist({ ruta: path.join(launchd, NOMBRE_PLIST_RECOLECTOR), execFile, rutaPlutil });
  if (!plist.ok) {
    registrar(AVISO_ACTIVO_PLIST);
    return SIN_ACTIVO;
  }
  if (plist.valor === null) {
    registrar(AVISO_ACTIVO_SIN_SHA);
    return SIN_ACTIVO;
  }
  // Solo una carpeta real cuenta (como en el listado de los eventos: ni un archivo ni un enlace).
  const comoCarpeta = async (ruta) => {
    const st = await estadisticas(ruta);
    if (typeof st?.isDirectory === 'function' && !st.isDirectory()) throw new Error('no es una carpeta');
    return st;
  };
  const avisos = { sinBirthtime: false };
  const ms = await horaDe(path.join(ejecutables, plist.valor), comoCarpeta, avisos);
  if (ms === null) {
    registrar(AVISO_ACTIVO_CARPETA);
    return SIN_ACTIVO;
  }
  if (avisos.sinBirthtime) registrar(AVISO_ACTIVO_MTIME);
  return ok({ ms, producto: PRODUCTO_ACTIVO, sha12: plist.valor });
}

/**
 * El lector del activo con su memoria de `ACTIVO_CACHE_MS`: dentro de ese plazo (y con un reloj que no va hacia atras) devuelve lo guardado, sin plutil ni lstat.
 * Nunca lanza: una excepcion de cualquier parte es «sin dato». Se crea una vez por proceso.
 * @param {Parameters<typeof leerDespliegueActivo>[0]} datos
 * @returns {(ahoraMs: number) => Promise<Readonly<{ok: true, valor: {ms: number, producto: 'cerebro', sha12: string}|null}>>}
 */
export function crearLectorDespliegueActivo(datos) {
  let guardado = null;
  return async function leerActivo(ahoraMs) {
    if (guardado !== null && Number.isFinite(ahoraMs) && ahoraMs >= guardado.ahoraMs && ahoraMs - guardado.ahoraMs < ACTIVO_CACHE_MS) return guardado.resultado;
    let resultado;
    try {
      resultado = await leerDespliegueActivo(datos);
    } catch {
      resultado = SIN_ACTIVO;
    }
    guardado = Number.isFinite(ahoraMs) ? { ahoraMs, resultado } : null;
    return resultado;
  };
}
