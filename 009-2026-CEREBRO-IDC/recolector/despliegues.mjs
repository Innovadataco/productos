/**
 * Fuente de despliegues de Cerebro: cada subcarpeta de `--ejecutables` cuyo nombre son 12 hex en
 * minuscula es un despliegue y su hora es el birthtime de la carpeta (si el sistema de archivos no lo
 * da, el mtime, y se deja dicho en el log). El plist de la web (`--plist-web`) se lee con
 * `plutil -convert json -o -` por `execFile`, sin shell, y de el SOLO se mira `ProgramArguments`: la
 * ruta `.../ejecutable/<sha12>/...` marca ese sha como EN PRODUCCION. Nunca falla: una carpeta o un plist
 * que no se pueden leer dejan una linea en el log, sin rutas, y la corrida sigue. Los 10 mas recientes.
 * Forma del evento: `esquema.mjs` (DESPLIEGUE: repo y producto `cerebro`, sin de, para, cantidad ni detalle).
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile as ejecutarProceso } from 'node:child_process';
import { ok } from './resultado.mjs';

export const MAXIMO_DESPLIEGUES = 10;
const RE_SHA12 = /^[0-9a-f]{12}$/;
const RE_RUTA_EJECUTABLE = /\/ejecutable\/([0-9a-f]{12})(?:\/|$)/;
const TIEMPO_PLUTIL_MS = 5 * 1000;
const TOPE_PLIST_BYTES = 256 * 1024;
const MARCA_PRODUCCION = ' · EN PRODUCCIÓN';

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** `plutil` con ruta absoluta: no se toma del PATH. */
export const RUTA_PLUTIL = '/usr/bin/plutil';

/** Ejecuta un proceso sin shell y devuelve su salida estandar. */
const correr = (execFile, cmd, args) => new Promise((resolver, rechazar) => {
  execFile(cmd, args, { shell: false, timeout: TIEMPO_PLUTIL_MS, maxBuffer: TOPE_PLIST_BYTES, windowsHide: true }, (error, stdout) => {
    if (error) rechazar(error);
    else resolver(String(stdout));
  });
});

/**
 * El sha12 de produccion segun el plist: la primera cadena de `ProgramArguments` con `/ejecutable/<sha12>`.
 * `rutaPlutil` es SOLO para pruebas: existe unicamente como argumento de la funcion (nunca por linea de
 * comandos, entorno, config ni plist) y debe ser una ruta absoluta; si no, `{ ok: false }` sin ejecutar nada.
 * @param {{ruta: string, execFile?: Function, rutaPlutil?: string}} datos
 * @returns {Promise<{ok: true, valor: string|null}|{ok: false}>} `valor` es `null` si ningun argumento lo trae
 */
export async function leerPlist({ ruta, execFile = ejecutarProceso, rutaPlutil = RUTA_PLUTIL }) {
  if (typeof ruta !== 'string' || !path.isAbsolute(ruta)) return { ok: false };
  if (typeof rutaPlutil !== 'string' || !path.isAbsolute(rutaPlutil)) return { ok: false };
  let plist;
  try {
    plist = JSON.parse(await correr(execFile, rutaPlutil, ['-convert', 'json', '-o', '-', ruta]));
  } catch {
    return { ok: false };
  }
  if (!esObjeto(plist)) return { ok: false };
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
