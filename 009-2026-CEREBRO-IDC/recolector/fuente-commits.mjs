/**
 * Fuente commits del dia. Puerto: `leerCommits({desdeMs, hastaMs})` ->
 * `[{repo, ms, carpeta|null, autoSync, asunto}]`. Este es el adaptador de git local
 * (Fábrica Cerebro, P1): hora, primera carpeta (en `codigo`), si el asunto empieza con
 * `auto-sync` y el asunto con tope de 300 (cerebro-2, sin filtro). El cuerpo del mensaje,
 * el autor y el hash no salen de aqui.
 */
import path from 'node:path';
import { REPOS } from './constantes.mjs';
import { cortar, TOPE_TITULO } from './texto.mjs';
import { falla } from './resultado.mjs';
import { fechaValida } from './tiempo.mjs';

const RE_REF = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/;
export const RE_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const RE_REGISTRO = /^([0-9a-f]{40,64})\t([0-9]{1,12})\t(.*)$/;
const MAXIMO_COMMITS = 5000;
const SEPARADOR = '\u0001';
const REPO_CON_CARPETA = 'codigo';
const PREFIJO_AUTO_SYNC = 'auto-sync';

/** El criterio de siempre: un commit es de auto-sync si su asunto empieza con `auto-sync`. */
export const esAutoSync = (asunto) => typeof asunto === 'string' && asunto.startsWith(PREFIJO_AUTO_SYNC);

/**
 * @param {unknown} cfg
 * @returns {boolean}
 */
export function configuracionValida(cfg) {
  return cfg !== null && typeof cfg === 'object'
    && typeof cfg.ruta === 'string' && path.isAbsolute(cfg.ruta)
    && typeof cfg.ref === 'string' && RE_REF.test(cfg.ref) && !cfg.ref.includes('..');
}

/**
 * Primera carpeta de un conjunto de rutas; `null` si el commit no toca ninguna
 * dentro de una carpeta.
 * @param {string[]} rutas
 * @returns {string|null}
 */
function primeraCarpeta(rutas) {
  const primera = rutas.find((r) => r !== '');
  const corte = primera === undefined ? -1 : primera.indexOf('/');
  return corte > 0 ? primera.slice(0, corte) : null;
}

/**
 * Convierte la salida de `git log` en registros. El sha solo sirve para no contar
 * dos veces un commit; no sale del lector.
 * @param {string} salida
 * @param {string} repo
 * @returns {Array<{sha: string, repo: string, ms: number, carpeta: string|null, autoSync: boolean, asunto: string}>}
 */
function leerRegistros(salida, repo) {
  const registros = [];
  for (const bloque of salida.split(SEPARADOR)) {
    const [cabecera, ...rutas] = bloque.split('\n');
    const m = RE_REGISTRO.exec(cabecera);
    if (m === null) continue;
    registros.push({
      sha: m[1],
      repo,
      ms: Number(m[2]) * 1000,
      carpeta: repo === REPO_CON_CARPETA ? primeraCarpeta(rutas) : null,
      autoSync: esAutoSync(m[3]),
      asunto: cortar(m[3], TOPE_TITULO),
    });
  }
  return registros;
}

/**
 * `git log` de un repo, solo el primer padre; con `-m` un merge trae las rutas
 * que fusiono (respecto de su primer padre).
 * @returns {Promise<string|null>} `null` si git falla
 */
async function listar(git, repo, ruta, filtro) {
  const args = ['log', '--first-parent', '-n', String(MAXIMO_COMMITS), '--format=%x01%H%x09%ct%x09%s'];
  if (repo === REPO_CON_CARPETA) args.push('--name-only', '-m');
  const r = await git(ruta, [...args, ...filtro, '--']);
  return r.ok ? r.valor : null;
}

/**
 * Punta (sha) de la rama.
 * @returns {Promise<string|null>}
 */
export async function leerPunta(git, cfg) {
  const r = await git(cfg.ruta, ['rev-parse', '--verify', '--quiet', `${cfg.ref}^{commit}`]);
  const sha = r.ok ? r.valor.trim() : '';
  return RE_SHA.test(sha) ? sha : null;
}

/**
 * La punta guardada sirve si tiene forma de sha, existe y es ancestro de la
 * punta actual. Si no, se vuelve a la ventana por hora.
 * @returns {Promise<boolean>}
 */
async function puntaVale(git, cfg, guardada, actual) {
  if (typeof guardada !== 'string' || !RE_SHA.test(guardada)) return false;
  const r = await git(cfg.ruta, ['rev-list', '-n', '1', `${actual}..${guardada}`, '--']);
  return r.ok && r.valor.trim() === '';
}

/**
 * Commits de un repo: los de la ventana por hora y, si hay punta valida, tambien
 * los de `punta..actual`; son nuevos estos ultimos (o, sin punta valida, los de
 * la ventana). Sin repeticiones.
 * @returns {Promise<{registros: object[], punta: string}|null>}
 */
async function leerRepo(git, repo, cfg, desdeMs, guardada) {
  const actual = await leerPunta(git, cfg);
  if (actual === null) return null;
  const ventana = await listar(git, repo, cfg.ruta, [`--since=${new Date(desdeMs - 1000).toISOString()}`, actual]);
  if (ventana === null) return null;
  const registros = leerRegistros(ventana, repo).filter((c) => c.ms >= desdeMs).map((c) => ({ ...c, nuevo: true }));
  if (!(await puntaVale(git, cfg, guardada, actual))) return { registros, punta: actual };
  const rango = await listar(git, repo, cfg.ruta, [`${guardada}..${actual}`]);
  if (rango === null) return null;
  const nuevos = new Set(leerRegistros(rango, repo).map((c) => c.sha));
  const enVentana = new Set(registros.map((c) => c.sha));
  const marcados = registros.map((c) => ({ ...c, nuevo: nuevos.has(c.sha) }));
  const extra = leerRegistros(rango, repo).filter((c) => !enVentana.has(c.sha)).map((c) => ({ ...c, nuevo: true }));
  return { registros: [...marcados, ...extra], punta: actual };
}

/**
 * @param {{git: Function, repos: Record<string, {ruta: string, ref: string}>}} datos
 * @returns {(rango: {desdeMs: number, hastaMs: number, puntas?: Record<string, unknown>}) => Promise<object>}
 */
export function crearLectorGit({ git, repos }) {
  return async function leerCommits({ desdeMs, hastaMs, puntas } = {}) {
    const rangoValido = fechaValida(desdeMs) && fechaValida(hastaMs) && desdeMs <= hastaMs;
    if (!rangoValido || !REPOS.every((r) => configuracionValida(repos?.[r]))) return falla('FUENTE');
    const commits = [];
    const puntasNuevas = {};
    for (const repo of REPOS) {
      const leido = await leerRepo(git, repo, repos[repo], desdeMs, puntas?.[repo]);
      if (leido === null) return falla('FUENTE');
      commits.push(...leido.registros.map(({ sha: _sha, ...c }) => c));
      puntasNuevas[repo] = leido.punta;
    }
    return Object.freeze({
      ok: true,
      valor: Object.freeze(commits.filter((c) => c.ms <= hastaMs).map((c) => Object.freeze(c))),
      puntas: Object.freeze(puntasNuevas),
    });
  };
}
