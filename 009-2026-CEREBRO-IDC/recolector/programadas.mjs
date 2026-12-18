/**
 * Lector de las tareas programadas del Monitor (OPCIONAL): une la app (`--programadas`, un archivo) y launchd
 * (`--launchd`, una carpeta de plists, mas `launchctl list`). Sin ninguna de las dos opciones no ejecuta ni avisa nada.
 *
 * «Sin dato»: `PROGRAMADAS_SIN_DATO` (`{sinDato: true}`) si no hay ninguna fuente configurada, o si UNA fuente configurada no se
 * pudo leer (el archivo de la app ausente o ilegible, la carpeta de launchd ilegible, o una lectura que lanza): una lista
 * parcial se leeria como completa. La lista vacia (`app: []`, `filas: []`) es solo «se leyo y no hay tareas». Un plist suelto
 * que no se pudo leer NO es sin dato (se omite, con su aviso); `launchctl` que falla deja las filas sin estados.
 *
 * Forma de `leer(ahoraMs)`, la unica (o `PROGRAMADAS_SIN_DATO`) y la que consume `derivarProgramadas` (`monitor-programadas.mjs`):
 *   `{app: [{displayName, cronExpression, enabled, lastRunAt}], launchd: {filas: [...de leerPlistsIdc], estados: Map|null}}`
 * `estados` va de la etiqueta (sin `com.idc.`) a su codigo de `launchctl`, o `null` si launchctl fallo. Nunca lanza.
 *
 * Costo: el resultado ENTERO se guarda 60 s (`LATIDO_FOTO_MS`), asi que en el residente (corridas cada 2 s)
 * `launchctl` y `plutil` corren a lo sumo una vez por minuto; ademas, un plist cuyo `mtime` y tamano no cambiaron no
 * vuelve a pasar por `plutil` (se guarda solo lo que la fuente mira de el, nunca sus argumentos ni su entorno).
 * Una fuente que falla deja UNA linea fija por `registrar` (nunca ruta ni valor) y todo sale sin dato; el
 * residente repite cada linea a lo sumo una vez por minuto (`guardian-avisos.mjs`).
 * Este modulo no importa `child_process`: `execFile` llega inyectado (`EXEC_REAL` de `despliegues.mjs`).
 */
import fs from 'node:fs/promises';
import { leerTareasApp } from './fuente-programadas-app.mjs';
import { leerLaunchctl, leerPlistsIdc } from './fuente-launchd.mjs';
import { PROGRAMADAS_SIN_DATO } from './monitor-programadas.mjs';
import { LATIDO_FOTO_MS } from './constantes.mjs';
import { congelar } from './resultado.mjs';

/** Cuanto vive el resultado completo antes de volver a leer las fuentes. */
export const PROGRAMADAS_CACHE_MS = LATIDO_FOTO_MS;

const AVISO_APP = 'aviso: programadas de la app no disponibles';
const AVISO_LAUNCHD = 'aviso: launchd no disponible';
const AVISO_PLIST = 'aviso: un plist de launchd no se pudo leer';

/** Las unicas claves del plist que la fuente mira; lo demas no se guarda en la cache. */
const CLAVES_PLIST = Object.freeze(['Label', 'StartInterval', 'StartCalendarInterval', 'KeepAlive', 'Disabled']);

const esTexto = (v) => typeof v === 'string' && v !== '';

/** @returns {string|null} el JSON del plist reducido a las claves que se miran, o `null` si no es un objeto JSON */
function reducir(stdout) {
  try {
    const crudo = JSON.parse(String(stdout));
    if (crudo === null || typeof crudo !== 'object' || Array.isArray(crudo)) return null;
    return JSON.stringify(Object.fromEntries(CLAVES_PLIST.filter((k) => Object.hasOwn(crudo, k)).map((k) => [k, crudo[k]])));
  } catch {
    return null;
  }
}

/**
 * Envuelve `execFile` y `lstat` para saltar `plutil` en un plist cuyo `mtime` y tamano no cambiaron.
 * @returns {{execFile: Function, estadisticas: Function, empezar: () => void, terminar: () => void}}
 */
function crearCachePlists(execFile) {
  const vistas = new Map();
  const guardados = new Map();
  const estadisticas = async (ruta) => {
    const st = await fs.lstat(ruta);
    vistas.set(ruta, { mtimeMs: Math.floor(st.mtimeMs), tamano: st.size });
    return st;
  };
  const conCache = (cmd, args, opciones, cb) => {
    const ruta = Array.isArray(args) && args[0] === '-convert' ? args[4] : undefined;
    const vista = ruta === undefined ? undefined : vistas.get(ruta);
    const previo = vista === undefined ? undefined : guardados.get(ruta);
    if (previo !== undefined && previo.mtimeMs === vista.mtimeMs && previo.tamano === vista.tamano) {
      cb(null, previo.salida, '');
      return;
    }
    execFile(cmd, args, opciones, (error, stdout, stderr) => {
      const salida = error || vista === undefined ? null : reducir(stdout);
      if (salida !== null) guardados.set(ruta, { ...vista, salida });
      cb(error, stdout, stderr);
    });
  };
  return {
    execFile: conCache,
    estadisticas,
    empezar: () => vistas.clear(),
    // lo que ya no esta en la carpeta no se guarda mas
    terminar: () => { for (const ruta of [...guardados.keys()]) if (!vistas.has(ruta)) guardados.delete(ruta); },
  };
}

/** @returns {Promise<Array<object>|null>} las tareas de la app (`[]` si no hay fuente); con falla, el aviso fijo y `null` */
async function leerApp(archivo, avisar) {
  if (archivo === null) return [];
  let r;
  try {
    r = await leerTareasApp({ archivo });
  } catch {
    r = { ok: false };
  }
  if (r.ok !== true) {
    avisar(AVISO_APP);
    return null;
  }
  return r.valor;
}

/**
 * @returns {Promise<{filas: object[], estados: Map<string, number>|null}|null>} launchd; cada falla deja su aviso fijo. Una carpeta
 *   ilegible da `null` (sin dato); `launchctl` que falla deja las filas sin estados y un plist suelto ilegible se omite
 */
async function leerLaunchd({ carpeta, execFile, rutaPlutil, rutaLaunchctl, cache, avisar }) {
  if (carpeta === null) return { filas: [], estados: null };
  cache.empezar();
  const intentar = async (fn) => {
    try {
      return await fn();
    } catch {
      return { ok: false };
    }
  };
  const [codigos, plists] = await Promise.all([
    intentar(() => leerLaunchctl({ execFile, rutaLaunchctl })),
    intentar(() => leerPlistsIdc({ carpeta, execFile: typeof execFile === 'function' ? cache.execFile : undefined, rutaPlutil, estadisticas: cache.estadisticas })),
  ]);
  cache.terminar();
  if (codigos.ok !== true || plists.ok !== true) avisar(AVISO_LAUNCHD);
  if (plists.ok !== true) return null;
  if (plists.valor.omitidos > 0) avisar(AVISO_PLIST);
  return { filas: plists.valor.filas, estados: codigos.ok === true ? codigos.valor : null };
}

/**
 * @param {{config: {programadas?: string, launchd?: string}, registrar?: (linea: string) => void, execFile?: Function, rutaPlutil?: string, rutaLaunchctl?: string}} datos
 *   `execFile` es el de `despliegues.mjs` (`EXEC_REAL`) o uno falso; `rutaPlutil` y `rutaLaunchctl` son solo para pruebas
 * @returns {Readonly<{leer: (ahoraMs: number) => Promise<{app: object[], launchd: {filas: object[], estados: Map<string, number>|null}}|{sinDato: true}>}>}
 */
export function crearLectorProgramadas({ config, registrar = () => {}, execFile, rutaPlutil, rutaLaunchctl } = {}) {
  const archivo = esTexto(config?.programadas) ? config.programadas : null;
  const carpeta = esTexto(config?.launchd) ? config.launchd : null;
  if (archivo === null && carpeta === null) return Object.freeze({ leer: async () => PROGRAMADAS_SIN_DATO });
  const avisar = (linea) => {
    try {
      registrar(linea);
    } catch {
      // un aviso que falla no tumba la lectura
    }
  };
  const cache = crearCachePlists(execFile);
  const memoria = { desde: 0, valor: null, enVuelo: null };
  const vigente = (ahoraMs) => memoria.valor !== null && Number.isFinite(ahoraMs) && ahoraMs >= memoria.desde && ahoraMs - memoria.desde < PROGRAMADAS_CACHE_MS;

  async function leerFuentes() {
    const [app, launchd] = await Promise.all([
      leerApp(archivo, avisar),
      leerLaunchd({ carpeta, execFile, rutaPlutil, rutaLaunchctl, cache, avisar }),
    ]);
    // si una fuente configurada fallo, toda la lista sale sin dato: una lista parcial se leeria completa
    return app === null || launchd === null ? PROGRAMADAS_SIN_DATO : congelar({ app, launchd });
  }

  return Object.freeze({
    async leer(ahoraMs) {
      if (vigente(ahoraMs)) return memoria.valor;
      if (memoria.enVuelo === null) {
        memoria.enVuelo = leerFuentes().then((valor) => {
          Object.assign(memoria, { valor, desde: ahoraMs });
          return valor;
        }).catch(() => PROGRAMADAS_SIN_DATO).finally(() => { memoria.enVuelo = null; });
      }
      return memoria.enVuelo;
    },
  });
}
