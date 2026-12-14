// @ts-check
/**
 * Carpeta de salida de las capturas del boceto: nunca dentro del clon (ni por `..`, ni por enlace).
 */
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';

const RELOJ = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', numberingSystem: 'latn',
});

/**
 * Ruta real del tramo existente más largo, más el resto sin existir. Un enlace roto es un error.
 * @param {string} absoluta
 * @returns {string}
 */
function realConResto(absoluta) {
  const resto = /** @type {string[]} */ ([]);
  let actual = absoluta;
  for (;;) {
    try {
      return join(realpathSync(actual), ...resto.reverse());
    } catch (error) {
      if (/** @type {any} */ (error).code !== 'ENOENT') throw error;
      if (existeComoEnlace(actual)) throw new Error('la ruta pasa por un enlace roto: no se sabe adónde apunta');
      resto.push(basename(actual));
      const padre = dirname(actual);
      if (padre === actual) throw error;
      actual = padre;
    }
  }
}

/** @param {string} ruta */
function existeComoEnlace(ruta) {
  try { return lstatSync(ruta).isSymbolicLink(); } catch { return false; }
}

/**
 * @param {string} ruta
 * @param {string[]} prohibidas
 * @returns {string} ruta real de la salida
 */
export function resolverSalida(ruta, prohibidas) {
  if (typeof ruta !== 'string' || !isAbsolute(ruta)) throw new Error('la carpeta de salida debe ser una ruta absoluta');
  if (!Array.isArray(prohibidas) || prohibidas.length === 0) throw new Error('faltan las carpetas prohibidas (el clon)');
  const real = realConResto(resolve(ruta));
  for (const prohibida of prohibidas) {
    const raiz = realpathSync(prohibida);
    if (real === raiz || real.startsWith(raiz + sep)) throw new Error('la salida cae dentro del clon: elija una carpeta fuera de él');
  }
  return real;
}

/**
 * Crea la carpeta de salida si no existe; si ya tiene contenido, no la toca.
 * @param {string} ruta
 * @param {string[]} prohibidas
 * @returns {string}
 */
export function crearSalida(ruta, prohibidas) {
  const real = resolverSalida(ruta, prohibidas);
  mkdirSync(real, { recursive: true });
  if (readdirSync(real).length > 0) throw new Error('la carpeta de salida ya existe y tiene archivos: no se pisa');
  return real;
}

/**
 * @param {number} ahoraMs
 * @returns {string} `f3-AAAAMMDD-HHMM` con la hora de Bogotá
 */
export function nombreCapturas(ahoraMs) {
  const p = new Map(RELOJ.formatToParts(ahoraMs).map((x) => [x.type, x.value]));
  return `f3-${p.get('year')}${p.get('month')}${p.get('day')}-${p.get('hour')}${p.get('minute')}`;
}

/** @param {string} archivo @returns {string} */
export function md5Archivo(archivo) {
  return createHash('md5').update(readFileSync(archivo)).digest('hex');
}

const CARPETA_PRODUCTO = '009-2026-CEREBRO-IDC';

/**
 * Raíces del clon, calculadas en tiempo de ejecución: sube desde `desde` hasta una carpeta
 * `009-2026-CEREBRO-IDC` (su padre es la raíz) o una con `.git`. En un worktree (`.git` es un
 * archivo con `gitdir:`) devuelve también el clon principal que lo contiene.
 * @param {string} desde ruta de un archivo o carpeta
 * @returns {string[]}
 */
export function raicesDelClon(desde) {
  let actual = resolve(desde);
  for (;;) {
    const raiz = basename(actual) === CARPETA_PRODUCTO ? dirname(actual) : (existsSync(join(actual, '.git')) ? actual : null);
    if (raiz !== null) return [...new Set([raiz, ...clonPrincipalDe(raiz)])];
    const padre = dirname(actual);
    if (padre === actual) throw new Error('no se encontró la raíz del clon (.git o 009-2026-CEREBRO-IDC) arriba de la ruta');
    actual = padre;
  }
}

/**
 * @param {string} raiz
 * @returns {string[]} el clon principal si `raiz` es un worktree, si no, nada
 */
function clonPrincipalDe(raiz) {
  const git = join(raiz, '.git');
  if (!existsSync(git) || !lstatSync(git).isFile()) return [];
  const gitdir = /^gitdir:\s*(.+)$/m.exec(readFileSync(git, 'utf8'))?.[1].trim();
  if (gitdir === undefined) return [];
  return [dirname(dirname(dirname(resolve(raiz, gitdir))))];
}

/**
 * Destino de las capturas: obligatorio, por argumento (carpeta exacta) o por `CEREBRO_BOCETOS`
 * (carpeta base; se le agrega el nombre con la hora de Bogotá). Sin ninguno, falla.
 * @param {{argumento?: string, entorno?: Record<string, string | undefined>, ahoraMs: number}} o
 * @returns {string}
 */
export function resolverDestino({ argumento, entorno = {}, ahoraMs }) {
  if (argumento) return argumento;
  const base = entorno.CEREBRO_BOCETOS;
  if (!base) throw new Error('falta la carpeta de salida: pase el argumento o defina CEREBRO_BOCETOS');
  return join(base, nombreCapturas(ahoraMs));
}
