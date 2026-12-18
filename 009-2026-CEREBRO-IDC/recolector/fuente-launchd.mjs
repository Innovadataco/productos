/**
 * Fuente de tareas programadas de IDC en launchd (solo lectura): `launchctl list` da el ultimo codigo
 * de salida de cada etiqueta `com.idc.*` y los plists de la carpeta de agentes dan el horario. Del plist
 * SOLO se miran `Label`, `StartInterval`, `StartCalendarInterval`, `KeepAlive` y `Disabled`; el objeto de
 * salida se arma nuevo, asi que `ProgramArguments`, el entorno, las rutas y todo lo demas no pasan nunca.
 * Los procesos corren por un `execFile` OBLIGATORIAMENTE inyectado (este modulo no importa `child_process`), sin shell. Las etiquetas de inversiones (008) no entran.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { ok, falla } from './resultado.mjs';
import { leerPlistJson } from './plist.mjs';

export const RUTA_LAUNCHCTL = '/bin/launchctl';
export const MAXIMO_PLISTS = 50;
export const TOPE_PLIST_BYTES = 256 * 1024;
const MAXIMO_CALENDARIOS = 20;
const TIEMPO_MS = 5 * 1000;
const TOPE_LAUNCHCTL_BYTES = 1024 * 1024;
const PREFIJO = 'com.idc.';
const RE_LINEA = /^(?:-|[0-9]+)\t(-?[0-9]+)\t(com\.idc\.[A-Za-z0-9._-]{1,64})$/;
const RE_ARCHIVO = /^com\.idc\.[A-Za-z0-9._-]{1,64}\.plist$/;
const RE_INVERSIONES = /008|inv|inversion/i;
const INTERVALO_MIN_S = 60;
const INTERVALO_MAX_S = 31 * 24 * 3600;
const CAMPOS_CALENDARIO = Object.freeze([
  ['Minute', 'minuto', 0, 59], ['Hour', 'hora', 0, 23], ['Day', 'dia', 1, 31], ['Month', 'mes', 1, 12], ['Weekday', 'semana', 0, 7],
]);

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const enRango = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

/** @returns {Promise<string>} salida estandar del proceso, sin shell */
const correr = (execFile, cmd, args) => new Promise((resolver, rechazar) => {
  execFile(cmd, args, { shell: false, timeout: TIEMPO_MS, maxBuffer: TOPE_LAUNCHCTL_BYTES, windowsHide: true }, (error, stdout) => {
    if (error) rechazar(error);
    else resolver(String(stdout));
  });
});

/**
 * Codigo de salida de cada tarea `com.idc.*` segun `launchctl list`. Solo cuentan las lineas
 * `pid<TAB>codigo<TAB>com.idc.<etiqueta>`; el resto se ignora y el pid no se guarda.
 * @param {{execFile: Function, rutaLaunchctl?: string}} datos `rutaLaunchctl` es solo para pruebas
 * @returns {Promise<Readonly<{ok: true, valor: Map<string, number>}|{ok: false, codigo: 'FUENTE'}>>}
 *   el mapa va de la etiqueta SIN el prefijo `com.idc.` (la misma de `leerPlistsIdc`) a su codigo de salida
 */
export async function leerLaunchctl({ execFile, rutaLaunchctl = RUTA_LAUNCHCTL } = {}) {
  if (typeof execFile !== 'function') return falla('FUENTE');
  let salida;
  try {
    salida = await correr(execFile, rutaLaunchctl, ['list']);
  } catch {
    return falla('FUENTE');
  }
  const codigos = new Map();
  for (const linea of salida.split('\n')) {
    const m = RE_LINEA.exec(linea);
    if (m !== null) codigos.set(m[2].slice(PREFIJO.length), Number(m[1]));
  }
  return ok(codigos);
}

/** Una entrada de `StartCalendarInterval`, o `null` si algun campo no es un entero en rango. */
function leerCalendario(entrada) {
  if (!esObjeto(entrada)) return null;
  const salida = {};
  for (const [clave, campo, min, max] of CAMPOS_CALENDARIO) {
    const v = entrada[clave];
    if (v === undefined) salida[campo] = null;
    else if (enRango(v, min, max)) salida[campo] = v;
    else return null;
  }
  return salida;
}

/**
 * Hasta 20 entradas validas del calendario (diccionario o arreglo); lo invalido se descarta.
 * `truncado` es true si el plist traia mas de 20 entradas: las que sobran se descartan y quien calcule la proxima
 * corrida no puede fiarse de las que quedan.
 */
function leerCalendarios(valor) {
  const entradas = Array.isArray(valor) ? valor : [valor];
  return { calendarios: entradas.slice(0, MAXIMO_CALENDARIOS).map(leerCalendario).filter((c) => c !== null), truncado: entradas.length > MAXIMO_CALENDARIOS };
}

/** La fila de un plist ya leido, o `null` si no es una tarea programada de esta fuente. */
function filaDe(etiqueta, plist, st) {
  if (plist.Label !== `${PREFIJO}${etiqueta}`) return null;
  if (plist.KeepAlive !== undefined && plist.KeepAlive !== false) return null;
  const intervaloS = enRango(plist.StartInterval, INTERVALO_MIN_S, INTERVALO_MAX_S) ? plist.StartInterval : null;
  const { calendarios, truncado } = leerCalendarios(plist.StartCalendarInterval);
  if (intervaloS === null && calendarios.length === 0) return null;
  return { etiqueta, intervaloS, calendarios, deshabilitado: plist.Disabled === true, truncado, mtimeMs: Math.floor(st.mtimeMs), tamano: st.size };
}

/** @returns {Promise<string[]|null>} nombres candidatos ordenados (maximo 50); `null` si no se puede listar */
async function listarCandidatos(carpeta) {
  try {
    const entradas = await fs.readdir(carpeta, { withFileTypes: true });
    return entradas
      .filter((e) => e.isFile() && RE_ARCHIVO.test(e.name) && !RE_INVERSIONES.test(e.name.slice(PREFIJO.length, -'.plist'.length)))
      .map((e) => e.name).sort().slice(0, MAXIMO_PLISTS);
  } catch {
    return null;
  }
}

/** Fila, `null` (no es programada) o `undefined` (no se pudo leer: se cuenta). */
async function leerUno(carpeta, nombre, { execFile, rutaPlutil, estadisticas }) {
  const ruta = path.join(carpeta, nombre);
  let st;
  try {
    st = await estadisticas(ruta);
  } catch {
    return undefined;
  }
  if (!st.isFile() || st.size > TOPE_PLIST_BYTES) return undefined;
  const plist = await leerPlistJson({ ruta, execFile, rutaPlutil });
  if (!plist.ok) return undefined;
  return filaDe(nombre.slice(PREFIJO.length, -'.plist'.length), plist.valor, st);
}

/**
 * Tareas programadas segun los plists `com.idc.*.plist` de una carpeta de agentes. Se omiten sin error los
 * servicios residentes (`KeepAlive` distinto de false), los que no tienen horario valido y los de inversiones.
 * `omitidos` cuenta los plists que NO se pudieron leer (lstat o plutil fallaron, no es objeto, pesa mas de
 * 256 KiB o no es un archivo regular): el llamador deja con eso un aviso fijo, sin rutas ni valores.
 * @param {{carpeta: string, execFile: Function, rutaPlutil?: string, estadisticas?: (ruta: string) => Promise<import('node:fs').Stats>}} datos
 *   `rutaPlutil` y `estadisticas` son solo para pruebas
 * @returns {Promise<Readonly<{ok: true, valor: {
 *   filas: {etiqueta: string, intervaloS: number|null, calendarios: {minuto: number|null, hora: number|null, dia: number|null, mes: number|null, semana: number|null}[], deshabilitado: boolean, truncado: boolean, mtimeMs: number, tamano: number}[],
 *   omitidos: number
 * }}|{ok: false, codigo: 'FUENTE'}>>} `etiqueta` va sin el prefijo `com.idc.`; filas ordenadas por nombre de archivo
 */
export async function leerPlistsIdc({ carpeta, execFile, rutaPlutil, estadisticas = (ruta) => fs.lstat(ruta) }) {
  if (typeof execFile !== 'function' || typeof carpeta !== 'string' || !path.isAbsolute(carpeta)) return falla('FUENTE');
  const nombres = await listarCandidatos(carpeta);
  if (nombres === null) return falla('FUENTE');
  const filas = [];
  let omitidos = 0;
  for (const nombre of nombres) {
    const fila = await leerUno(carpeta, nombre, { execFile, rutaPlutil, estadisticas });
    if (fila === undefined) omitidos += 1;
    else if (fila !== null) filas.push(fila);
  }
  return ok({ filas, omitidos });
}
