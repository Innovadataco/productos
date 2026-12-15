/**
 * Repos git INVENTADOS con historia, hechos con UN solo `git fast-import` (cientos de commits sin lanzar cientos de
 * procesos). Sin configuracion global ni del sistema, sin plantillas (sin hooks), autor y correo inventados. Despues
 * de importar se deja el arbol de trabajo igual al ultimo commit y `origin/main` en el mismo commit (sin red).
 */
import { execFileSync } from 'node:child_process';
import { crearRepo, fijarRefRemoto, revParse, entorno } from '../../pruebas/recolector/apoyo/repo-git.mjs';
import { SEGUNDO_MS } from '../../recolector/constantes.mjs';

const AUTOR = 'Prueba';
const CORREO = 'prueba@example.invalid';
const MODO_ARCHIVO = '100644';

/** @returns {Buffer} el flujo de `git fast-import` de los commits (del mas viejo al mas nuevo) */
export function flujoDeCommits(commits) {
  const partes = [];
  for (const c of commits) {
    const mensaje = Buffer.from(c.mensaje);
    partes.push(Buffer.from(`commit refs/heads/main\ncommitter ${AUTOR} <${CORREO}> ${Math.floor(c.ms / SEGUNDO_MS)} +0000\ndata ${mensaje.length}\n`), mensaje, Buffer.from('\n'));
    for (const [ruta, contenido] of Object.entries(c.archivos)) {
      const bytes = Buffer.from(contenido);
      partes.push(Buffer.from(`M ${MODO_ARCHIVO} inline ${ruta}\ndata ${bytes.length}\n`), bytes, Buffer.from('\n'));
    }
    partes.push(Buffer.from('\n'));
  }
  return Buffer.concat(partes);
}

/**
 * @param {string} ruta carpeta nueva dentro de un temporal
 * @param {Array<{ms: number, mensaje: string, archivos: Record<string, string>}>} commits del mas viejo al mas nuevo (al menos uno)
 * @returns {string} la misma ruta
 */
export function crearRepoConHistoria(ruta, commits) {
  crearRepo(ruta);
  // Sin las fechas de entorno: fast-import las tomaria como fecha del autor y las del flujo son las que valen.
  const { GIT_AUTHOR_DATE: _a, GIT_COMMITTER_DATE: _c, ...env } = entorno(0);
  execFileSync('git', ['fast-import', '--quiet'], { cwd: ruta, env, input: flujoDeCommits(commits), stdio: ['pipe', 'ignore', 'pipe'] });
  execFileSync('git', ['reset', '-q', '--hard', 'HEAD'], { cwd: ruta, env, stdio: 'ignore' });
  fijarRefRemoto(ruta, 'origin/main', revParse(ruta, 'HEAD'));
  return ruta;
}
