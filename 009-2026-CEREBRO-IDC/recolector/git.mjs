/**
 * Unica puerta a git. Solo lectura: `execFile` sin shell, `--no-optional-locks`
 * primero, `core.fsmonitor=false`, `GIT_OPTIONAL_LOCKS=0`, subcomandos de lista
 * cerrada, tiempo y tamano de salida acotados. El recolector no escribe en
 * `.git` (ESPECIFICACION §3 y criterio 7).
 *
 * Codigos de falla (internos; el orquestador los traduce a FUENTE):
 * `RECHAZADO` (no se ejecuto), `EJECUCION` (no arranco, tiempo o tope de salida)
 * y `SALIDA` (git termino con error).
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { ok, falla } from './resultado.mjs';

export const SUBCOMANDOS = Object.freeze(['log', 'ls-tree', 'show', 'rev-parse', 'rev-list', 'status', 'blame']);

/** Tope de tiempo de cada llamada a git. */
export const TIEMPO_MAXIMO_MS = 20 * 1000;
const TOPE_SALIDA = 8 * 1024 * 1024;

/** Opciones que escriben archivos, ejecutan programas o cambian de repositorio. */
const OPCION_PROHIBIDA = /^--(output|ext-diff|textconv|exec-path|git-dir|work-tree|namespace|upload-pack|open-files-in-pager|paginate|no-index)\b/;

/**
 * `blame` (solo lo usa `fecha-tablero.mjs`): lista BLANCA de opciones. `--porcelain` y `--line-porcelain` son la salida legible por programa; `--no-textconv` impide que git ejecute un
 * programa de conversion de la configuracion. Cualquier otra opcion (`--contents` y `-S` leen otros archivos, `-L` cambia el rango...) se rechaza sin ejecutar.
 */
const OPCIONES_BLAME = new Set(['--porcelain', '--line-porcelain', '--no-textconv', '--']);
const blameLimpio = (args) => args.slice(1).every((a) => !a.startsWith('-') || OPCIONES_BLAME.has(a));

/** Variables del proceso que se pasan a git; ninguna otra (en especial ninguna `GIT_*` de la sesion). */
const HEREDADAS = ['PATH', 'HOME', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM'];

/**
 * @param {Record<string, string|undefined>} base
 * @returns {Record<string, string>}
 */
function armarEntorno(base) {
  const env = {};
  for (const clave of HEREDADAS) if (typeof base[clave] === 'string') env[clave] = base[clave];
  return { ...env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_PAGER: 'cat', LC_ALL: 'C' };
}

/**
 * @param {unknown} repo
 * @param {unknown} args
 * @returns {boolean}
 */
function permitido(repo, args) {
  if (typeof repo !== 'string' || !path.isAbsolute(repo) || repo.includes('\0')) return false;
  if (!Array.isArray(args) || args.length === 0) return false;
  if (!args.every((a) => typeof a === 'string' && !a.includes('\0'))) return false;
  return SUBCOMANDOS.includes(args[0]) && !args.slice(1).some((a) => OPCION_PROHIBIDA.test(a)) && (args[0] !== 'blame' || blameLimpio(args));
}

/**
 * @param {{code?: unknown, killed?: boolean, signal?: unknown}} err
 * @returns {'SALIDA'|'EJECUCION'}
 */
function clasificar(err) {
  const termino = typeof err?.code === 'number' && !err.killed && !err.signal;
  return termino ? 'SALIDA' : 'EJECUCION';
}

/**
 * @param {{
 *   ejecutar?: Function, binario?: string, timeoutMs?: number,
 *   maxBuffer?: number, entorno?: Record<string, string|undefined>
 * }} [opciones]
 * @returns {(repo: string, args: string[]) => Promise<Readonly<{ok: true, valor: string}|{ok: false, codigo: string}>>}
 */
export function crearGit({
  ejecutar = promisify(execFile), binario = 'git', timeoutMs = TIEMPO_MAXIMO_MS,
  maxBuffer = TOPE_SALIDA, entorno = process.env,
} = {}) {
  const env = armarEntorno(entorno);
  return async function git(repo, args) {
    if (!permitido(repo, args)) return falla('RECHAZADO');
    const comando = ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', ...args];
    try {
      const { stdout } = await ejecutar(binario, comando, {
        cwd: repo, env, timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer, encoding: 'utf8', windowsHide: true,
      });
      return ok(String(stdout));
    } catch (err) {
      return falla(clasificar(err));
    }
  };
}
