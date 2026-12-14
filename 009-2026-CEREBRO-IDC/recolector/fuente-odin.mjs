/**
 * Fuente sincronia de ODIN: solo `git` local de solo lectura (ESPECIFICACION §3).
 * Nunca se publican rutas, mensajes ni conteos exactos: el resultado lleva el
 * tramo de pendientes, un booleano y horas.
 */
import { VENTANA_EVENTOS_MS } from './constantes.mjs';
import { ok, falla } from './resultado.mjs';

const RE_SHA = /^([0-9a-f]{40}|[0-9a-f]{64})\n?$/;
const RE_ENTERO = /^[0-9]{1,9}\n?$/;
const RE_SEGUNDOS = /^[0-9]{1,12}$/;
const RE_ENTRADA_REFLOG = /^origin\/main@\{([0-9]{1,12})\}$/;
const MAXIMO_ENTRADAS = 5000;
const REF_ORIGEN = 'refs/remotes/origin/main';

/**
 * @param {number} n pendientes: commits sin subir mas archivos sin commit
 * @returns {'0'|'1_9'|'10_MAS'}
 */
export function tramoPendientes(n) {
  if (n <= 0) return '0';
  return n < 10 ? '1_9' : '10_MAS';
}

/**
 * Horas (ms) de una salida con un entero (segundos) por linea; descarta lo que no lo es.
 * @param {string} salida
 * @returns {number[]}
 */
function leerSegundos(salida) {
  return salida.split('\n').filter((l) => RE_SEGUNDOS.test(l)).slice(0, MAXIMO_ENTRADAS).map((l) => Number(l) * 1000);
}

/**
 * Horas (ms) de las entradas del reflog, de lineas `origin/main@{<segundos>}`.
 * @param {string} salida
 * @returns {number[]}
 */
function leerEntradasReflog(salida) {
  const horas = [];
  for (const linea of salida.split('\n').slice(0, MAXIMO_ENTRADAS)) {
    const m = RE_ENTRADA_REFLOG.exec(linea);
    if (m !== null) horas.push(Number(m[1]) * 1000);
  }
  return horas;
}

/**
 * Sincronizaciones: una entrada por cada movimiento del reflog de
 * `refs/remotes/origin/main` (el push de odin-sync), mas nueva primero. Un reflog
 * vacio o ausente no es una falla: se cae a la hora del commit mas nuevo.
 * @returns {Promise<{syncs: number[], respaldoMs: number|null}|null>} `null` si git falla
 */
async function leerSincronizaciones(git, repo, ahoraMs) {
  // `%ct` seria la hora del commit; la del movimiento del reflog sale con `%gd` y `--date=unix`.
  const reflog = await git(repo, ['log', '-g', '--date=unix', '--format=%gd', REF_ORIGEN, '--']);
  const horas = reflog.ok ? leerEntradasReflog(reflog.valor).filter((ms) => ms <= ahoraMs) : [];
  const syncs = horas.sort((a, b) => b - a);
  if (syncs.length > 0) return { syncs, respaldoMs: null };
  const commit = await git(repo, ['log', '-1', '--format=%ct', 'origin/main', '--']);
  if (!commit.ok) return null;
  const hora = leerSegundos(commit.valor).filter((ms) => ms <= ahoraMs);
  return { syncs: [], respaldoMs: hora.length > 0 ? hora[0] : null };
}

/**
 * Hora del commit sin subir mas viejo (`origin/main..HEAD`, minimo de `%ct`).
 * `null` si no hay commits sin subir. Un commit con hora futura cuenta como edad
 * 0 (se recorta a ahora). Con mas de MAXIMO_ENTRADAS lineas son miles de commits
 * sin subir, que si es atraso: devuelve 0, que asegura ATENCION.
 * @returns {Promise<{ms: number|null}|null>} `null` si git falla
 */
async function leerMasViejoSinSubir(git, repo, ahoraMs) {
  const r = await git(repo, ['log', '--format=%ct', 'origin/main..HEAD', '--']);
  if (!r.ok) return null;
  const lineas = r.valor.split('\n').filter((l) => l !== '');
  if (lineas.length > MAXIMO_ENTRADAS) return { ms: 0 };
  const horas = leerSegundos(lineas.join('\n'));
  return { ms: horas.length > 0 ? Math.min(Math.min(...horas), ahoraMs) : null };
}

/**
 * @param {Function} git
 * @param {string} repo
 * @returns {Promise<{head: string, origen: string, adelante: number, archivos: number}|null>}
 */
async function consultar(git, repo) {
  const head = await git(repo, ['rev-parse', '--verify', 'HEAD', '--']);
  const origen = await git(repo, ['rev-parse', '--verify', 'origin/main', '--']);
  const adelante = await git(repo, ['rev-list', '--count', 'origin/main..HEAD', '--']);
  const estado = await git(repo, ['status', '--porcelain', '--untracked-files=all', '--']);
  const todas = [head, origen, adelante, estado];
  if (!todas.every((r) => r.ok)) return null;
  if (!RE_SHA.test(head.valor) || !RE_SHA.test(origen.valor) || !RE_ENTERO.test(adelante.valor)) return null;
  return {
    head: head.valor.trim(),
    origen: origen.valor.trim(),
    adelante: Number(adelante.valor),
    archivos: estado.valor.split('\n').filter((l) => l !== '').length,
  };
}

/**
 * @param {{git: Function, repo: string, ahoraMs: number}} opciones
 */
export async function leerOdin({ git, repo, ahoraMs } = {}) {
  const c = await consultar(git, repo);
  if (c === null) return falla('FUENTE');
  const s = await leerSincronizaciones(git, repo, ahoraMs);
  if (s === null) return falla('FUENTE');
  const sinSubir = await leerMasViejoSinSubir(git, repo, ahoraMs);
  if (sinSubir === null) return falla('FUENTE');
  const pendientes = c.adelante + c.archivos;
  const desde = ahoraMs - VENTANA_EVENTOS_MS;
  return ok({
    sincronizado: c.head === c.origen && pendientes === 0,
    pendientes: tramoPendientes(pendientes),
    ultimaSyncMs: s.syncs.length > 0 ? s.syncs[0] : s.respaldoMs,
    syncs: s.syncs.filter((ms) => ms >= desde),
    masViejoSinSubirMs: sinSubir.ms,
  });
}
