/**
 * Repos git de prueba, solo en temporales. Sin configuracion global ni del
 * sistema, autor y fecha por variables de entorno, sin hooks.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const AUTOR = 'Prueba';
const CORREO = 'prueba@example.invalid';
const FECHA_BASE = 1_700_000_000_000;

/**
 * Entorno para correr git sin tocar ninguna configuracion.
 * @param {number} ms fecha del commit, en milisegundos
 * @returns {Record<string, string>}
 */
export function entorno(ms) {
  const fecha = `${Math.floor(ms / 1000)} +0000`;
  return {
    PATH: process.env.PATH ?? '',
    HOME: '/nonexistent',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: AUTOR,
    GIT_AUTHOR_EMAIL: CORREO,
    GIT_COMMITTER_NAME: AUTOR,
    GIT_COMMITTER_EMAIL: CORREO,
    GIT_AUTHOR_DATE: fecha,
    GIT_COMMITTER_DATE: fecha,
  };
}

/**
 * @param {string} repo
 * @param {string[]} args
 * @param {number} [ms]
 * @returns {string}
 */
function git(repo, args, ms = FECHA_BASE) {
  return execFileSync('git', args, { cwd: repo, env: entorno(ms), encoding: 'utf8' });
}

/**
 * Crea un repo vacio con rama `main` y sin plantillas (sin hooks de ejemplo).
 * @param {string} ruta carpeta nueva, dentro de un temporal
 * @returns {string} la misma ruta
 */
export function crearRepo(ruta) {
  fs.mkdirSync(ruta, { recursive: true });
  git(ruta, ['init', '-q', '-b', 'main', '--template=']);
  return ruta;
}

/**
 * Escribe archivos y hace un commit con la fecha dada.
 * @param {string} repo
 * @param {{archivos: Record<string, string>, mensaje: string, ms: number}} datos
 * @returns {string} hash del commit
 */
export function confirmar(repo, { archivos, mensaje, ms }) {
  for (const [rel, contenido] of Object.entries(archivos)) {
    const destino = path.join(repo, rel);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, contenido);
  }
  git(repo, ['add', '-A'], ms);
  git(repo, ['commit', '-q', '--allow-empty', '--no-verify', '-m', mensaje], ms);
  return revParse(repo, 'HEAD');
}

/**
 * Borra un archivo del arbol de trabajo (el siguiente `confirmar` lo registra).
 * @param {string} repo
 * @param {string} rel
 */
export function borrarArchivo(repo, rel) {
  fs.rmSync(path.join(repo, rel), { force: true });
}

/**
 * @param {string} repo
 * @param {string} ref
 * @returns {string}
 */
export function revParse(repo, ref) {
  return git(repo, ['rev-parse', ref]).trim();
}

/**
 * Crea una referencia como `origin/main` sin red y SIN reflog (para que el reflog
 * de una prueba sea solo el que ella escribe con `escribirReflog`).
 * @param {string} repo
 * @param {string} ref por ejemplo `origin/main`
 * @param {string} sha
 */
export function fijarRefRemoto(repo, ref, sha) {
  git(repo, ['-c', 'core.logAllRefUpdates=false', 'update-ref', `refs/remotes/${ref}`, sha]);
}

/**
 * Escribe el reflog de `refs/remotes/<ref>` con una entrada por hora (git no deja
 * fijar la hora de una entrada por entorno: usa el reloj). Del mas viejo al mas nuevo.
 * @param {string} repo
 * @param {string} ref por ejemplo `origin/main`
 * @param {number[]} horasMs una entrada por cada movimiento
 */
export function escribirReflog(repo, ref, horasMs) {
  const sha = revParse(repo, `refs/remotes/${ref}`);
  const archivo = path.join(repo, '.git', 'logs', 'refs', 'remotes', ...ref.split('/'));
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  let previo = '0'.repeat(sha.length);
  const lineas = [...horasMs].sort((a, b) => a - b).map((ms) => {
    const linea = `${previo} ${sha} ${AUTOR} <${CORREO}> ${Math.floor(ms / 1000)} +0000\tfetch origin: fast-forward`;
    previo = sha;
    return linea;
  });
  fs.writeFileSync(archivo, `${lineas.join('\n')}\n`);
}
