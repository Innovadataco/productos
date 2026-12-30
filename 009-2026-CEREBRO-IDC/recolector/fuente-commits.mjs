/**
 * Fuente commits del dia. Puerto: `leerCommits({desdeMs, hastaMs, puntas})` ->
 * `{ok, valor: [{repo, ms, carpeta|null, carpetas?, autoSync, asunto, nuevo}], puntas}`. Este es el adaptador de git local
 * (Fábrica Cerebro, P1): hora, carpetas de proyecto que toca el commit (en `codigo`), si el asunto empieza con
 * `auto-sync` y el asunto con tope de 300 (cerebro-2, sin filtro). El cuerpo del mensaje, el autor y el hash no salen de aqui.
 *
 * Carpetas (solo `codigo`): un commit pertenece a TODAS las carpetas de proyecto que toca (`carpetas`, congelada, en el orden de `CARPETA_PROYECTO_MONITOR`); `carpeta` es la
 * primera o `null` (un commit que solo toca `.github`, la raiz u otra carpeta). La pertenencia sale de una consulta por carpeta, la misma que usa la etapa
 * (`git log --first-parent -- <carpeta>`, en `ultimos-commits.mjs`), y NO de la lista de rutas del commit: la salida no depende de cuantas rutas toca un commit.
 * `gestion` y `odin` no llevan `carpetas`.
 *
 * Commits enormes: la llamada de cabeceras lleva el asunto acotado por git (`%<(N,trunc)`) y ninguna ruta. `trunc` cuenta columnas y NO acota un asunto de ancho cero,
 * de secuencias ANSI, de combinantes ni de bytes invalidos; por eso hay dos redes. Red A: si las cabeceras fallan, se repiten SIN asunto (asunto '') y el auto-sync se decide con
 * `--grep=^auto-sync` (limite: `--grep` mira todo el mensaje, no solo el asunto; vale solo en este modo degradado). Red B: si tambien falla, ese repo se OMITE en esa corrida, su punta
 * no avanza (la proxima corrida buena trae lo omitido como nuevo) y los otros repos salen; con los tres omitidos la fuente falla (FUENTE). Lo mismo si falla la consulta de CUALQUIER carpeta
 * (ventana o rango): un `carpetas` incompleto abriria la guardia de privacidad de [008] y perderia el evento. Cada lectura con un repo omitido o leido en parte avisa UNA vez, con la linea fija `AVISO_COMMITS_EN_PARTE` (sin repo, ruta ni texto) por el `registrar` opcional.
 *
 * El formato de `git log` no se puede forjar: cada registro va entre marcas NUL (`MARCA`), que ni un asunto ni una ruta pueden llevar, y la cabecera se
 * valida entera (sha exacto, hora y asunto); un asunto con U+0001, tabuladores o la forma de un registro sigue siendo UN commit.
 */
import path from 'node:path';
import { CARPETA_PROYECTO_MONITOR, REPOS, SEGUNDO_MS } from './constantes.mjs';
import { cortar, TOPE_TITULO } from './texto.mjs';
import { falla } from './resultado.mjs';
import { fechaValida } from './tiempo.mjs';

const RE_REF = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/;
export const RE_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
/** La cabecera de un registro: sha exacto, hora en segundos y el asunto, sea cual sea (`.` no acepta CR, U+2028 ni U+2029 y haria desaparecer el commit). */
const RE_REGISTRO = /^([0-9a-f]{40}|[0-9a-f]{64})\t([0-9]{1,12})\t([\s\S]*)$/;
const MAXIMO_COMMITS = 5 * 10 ** 3;
/**
 * Marca de registro de `git log`: NUL. Git no admite un NUL en un asunto (lo corta ahi) ni en una ruta, asi que ni el asunto ni una ruta pueden
 * forjar un registro; U+0001, el separador de antes, si lo puede escribir quien commitea. El asunto se corta en el primer U+0001 (como lo cortaba el
 * separador viejo): un asunto con ese caracter sigue siendo UN commit.
 */
const MARCA = '\0';
const SEPARADOR_ASUNTO = '\u0001';
const ESPACIO = 0x20;
const REPO_CON_CARPETA = 'codigo';
const PREFIJO_AUTO_SYNC = 'auto-sync';
/**
 * Ancho del asunto que se pide a git (`%<(N,trunc)`). `trunc` cuenta COLUMNAS: un caracter ancho ocupa 2 y una unidad UTF-16; con `2 x TOPE_TITULO` mas un margen, un asunto de hasta
 * `TOPE_TITULO` unidades llega entero y uno mas largo conserva al menos `TOPE_TITULO` unidades, asi que `cortar` da lo mismo que con el asunto completo. git rellena con espacios hasta N.
 */
const MARGEN_ANCHO = 40;
const ANCHO_ASUNTO = 2 * TOPE_TITULO + MARGEN_ANCHO;
const FORMATO_CON_ASUNTO = `--format=%x00%H%x09%ct%x09%<(${ANCHO_ASUNTO},trunc)%s%x00`;
const FORMATO_SIN_ASUNTO = '--format=%x00%H%x09%ct%x09%x00';
const FORMATO_SHA = '--format=%H';
const ARGS_LOG = Object.freeze(['log', '--first-parent', '-n', String(MAXIMO_COMMITS)]);
const GREP_AUTO_SYNC = `--grep=^${PREFIJO_AUTO_SYNC}`;
/** Las carpetas de proyecto del monitor, en su orden canonico: el de `carpetas`. */
const CARPETAS_DE_PROYECTO = Object.freeze(Object.keys(CARPETA_PROYECTO_MONITOR));
/** La unica linea de aviso del lector: sin repo, ruta ni texto. */
export const AVISO_COMMITS_EN_PARTE = 'aviso: commits leidos en parte';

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
 * Quita el relleno de espacios U+0020 que `%<(N,trunc)` deja al final, con un recorrido desde el final (una expresion `/ +$/` es cuadratica con muchos espacios internos).
 * git ya quita los espacios finales del asunto: todo el que queda al final es relleno.
 */
function quitarRelleno(texto) {
  let fin = texto.length;
  while (fin > 0 && texto.charCodeAt(fin - 1) === ESPACIO) fin -= 1;
  return fin === texto.length ? texto : texto.slice(0, fin);
}

/**
 * Convierte la salida de las cabeceras de `git log` en registros. El sha solo sirve para unir con la pertenencia a carpetas y para no contar
 * dos veces un commit; no sale del lector.
 * La salida es `(MARCA cabecera MARCA salto-de-linea)*`: partida por la marca, las cabeceras son los trozos de lugar impar. Como ni el asunto ni una ruta pueden llevar la marca,
 * cada commit da EXACTAMENTE un registro; una cabecera que no tiene la forma exacta (sha, hora y asunto) no da registro.
 * @param {string} salida
 * @param {string} repo
 * @returns {Array<{sha: string, repo: string, ms: number, carpeta: null, autoSync: boolean, asunto: string}>}
 */
function leerRegistros(salida, repo) {
  const registros = [];
  const trozos = salida.split(MARCA);
  for (let i = 1; i < trozos.length; i += 2) {
    const m = RE_REGISTRO.exec(trozos[i]);
    if (m === null) continue;
    const asunto = quitarRelleno(m[3]).split(SEPARADOR_ASUNTO)[0];
    registros.push({ sha: m[1], repo, ms: Number(m[2]) * SEGUNDO_MS, carpeta: null, autoSync: esAutoSync(asunto), asunto: cortar(asunto, TOPE_TITULO) });
  }
  return registros;
}

/** @returns {Set<string>} los sha de una salida de `git log --format=%H` (una linea por commit; lo que no tiene forma de sha se ignora) */
const shasDe = (salida) => new Set(salida.split('\n').filter((linea) => RE_SHA.test(linea)));

/** @returns {Promise<string|null>} la salida de git, o `null` si git falla (la puerta unica no lanza; si lanzara, tambien es una falla) */
async function consultar(git, ruta, args) {
  try {
    const r = await git(ruta, args);
    return r?.ok === true && typeof r.valor === 'string' ? r.valor : null;
  } catch {
    return null;
  }
}

/**
 * Cabeceras de los commits del filtro, con el asunto acotado (red A: sin asunto y con el auto-sync por `--grep`).
 * @returns {Promise<{registros: object[], parcial: boolean}|null>} `null` si fallan las dos (red B)
 */
async function leerCabeceras(git, repo, ruta, filtro) {
  const completa = await consultar(git, ruta, [...ARGS_LOG, FORMATO_CON_ASUNTO, ...filtro, '--']);
  if (completa !== null) return { registros: leerRegistros(completa, repo), parcial: false };
  const [sinAsunto, deAutoSync] = await Promise.all([
    consultar(git, ruta, [...ARGS_LOG, FORMATO_SIN_ASUNTO, ...filtro, '--']),
    consultar(git, ruta, [...ARGS_LOG, '--basic-regexp', GREP_AUTO_SYNC, FORMATO_SHA, ...filtro, '--']),
  ]);
  if (sinAsunto === null || deAutoSync === null) return null;
  const marcados = shasDe(deAutoSync);
  return { registros: leerRegistros(sinAsunto, repo).map((c) => ({ ...c, autoSync: marcados.has(c.sha) })), parcial: true };
}

/**
 * A que commits del filtro toca cada carpeta de proyecto: una consulta por carpeta, en paralelo, la misma de la etapa (`ultimos-commits.mjs`).
 * @returns {Promise<{porCarpeta: Map<string, Set<string>>, completo: boolean}>} una consulta que falla deja a esa carpeta sin entrada
 */
async function leerPertenencias(git, ruta, filtro) {
  const salidas = await Promise.all(CARPETAS_DE_PROYECTO.map((c) => consultar(git, ruta, [...ARGS_LOG, FORMATO_SHA, ...filtro, '--', c])));
  const porCarpeta = new Map();
  salidas.forEach((salida, i) => { if (salida !== null) porCarpeta.set(CARPETAS_DE_PROYECTO[i], shasDe(salida)); });
  return { porCarpeta, completo: porCarpeta.size === CARPETAS_DE_PROYECTO.length };
}

/** El commit con sus carpetas de proyecto (congeladas, en orden canonico) y `carpeta` = la primera o null. */
function conCarpetas(commit, porCarpeta) {
  const carpetas = Object.freeze(CARPETAS_DE_PROYECTO.filter((c) => porCarpeta.get(c)?.has(commit.sha) === true));
  return { ...commit, carpetas, carpeta: carpetas[0] ?? null };
}

/**
 * Los commits de un repo (solo el primer padre) que cumplen el filtro (`--since`, o un rango).
 * @returns {Promise<{registros: object[], parcial: boolean}|null>} `null` si ni la red A pudo leer las cabeceras, o si falla la consulta de CUALQUIER carpeta
 *   (con `carpetas` incompleto la guardia de privacidad de [008] fallaria abierta y la punta avanzaria sobre un commit sin carpeta)
 */
async function listar(git, repo, ruta, filtro) {
  const [cabeceras, pertenencias] = await Promise.all([
    leerCabeceras(git, repo, ruta, filtro),
    repo === REPO_CON_CARPETA ? leerPertenencias(git, ruta, filtro) : null,
  ]);
  if (cabeceras === null) return null;
  if (pertenencias === null) return cabeceras;
  if (!pertenencias.completo) return null;
  return { registros: cabeceras.registros.map((c) => conCarpetas(c, pertenencias.porCarpeta)), parcial: cabeceras.parcial };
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
 * la ventana). Sin repeticiones. Con la punta guardada igual a la actual no hay nada nuevo: no se
 * pregunta `rev-list` ni se lee el rango.
 * @returns {Promise<{estado: 'ok', registros: object[], punta: string, parcial: boolean}|{estado: 'omitido', punta: string|null, parcial: true}|{estado: 'fuente'}>}
 *   `omitido` (red B): git no pudo leer las cabeceras; la punta que sale es la guardada, para que lo omitido llegue como nuevo en la corrida buena siguiente.
 */
async function leerRepo(git, repo, cfg, desdeMs, guardada) {
  const actual = await leerPunta(git, cfg);
  if (actual === null) return { estado: 'fuente' };
  const [ventana, vale] = await Promise.all([
    listar(git, repo, cfg.ruta, [`--since=${new Date(desdeMs - SEGUNDO_MS).toISOString()}`, actual]),
    guardada === actual ? true : puntaVale(git, cfg, guardada, actual),
  ]);
  const omitido = { estado: 'omitido', punta: typeof guardada === 'string' && RE_SHA.test(guardada) ? guardada : null, parcial: true };
  if (ventana === null) return omitido;
  const enVentana = ventana.registros.filter((c) => c.ms >= desdeMs);
  if (!vale) return { estado: 'ok', registros: enVentana.map((c) => ({ ...c, nuevo: true })), punta: actual, parcial: ventana.parcial };
  const rango = guardada === actual ? { registros: [], parcial: false } : await listar(git, repo, cfg.ruta, [`${guardada}..${actual}`]);
  if (rango === null) return omitido;
  const nuevos = new Set(rango.registros.map((c) => c.sha));
  const vistos = new Set(enVentana.map((c) => c.sha));
  const marcados = enVentana.map((c) => ({ ...c, nuevo: nuevos.has(c.sha) }));
  const extra = rango.registros.filter((c) => !vistos.has(c.sha)).map((c) => ({ ...c, nuevo: true }));
  return { estado: 'ok', registros: [...marcados, ...extra], punta: actual, parcial: ventana.parcial || rango.parcial };
}

/** Avisa con la linea fija; el aviso nunca tumba la lectura (sin `registrar`, o `registrar` que lanza o rechaza, no pasa nada). */
function avisar(registrar) {
  if (typeof registrar !== 'function') return;
  try {
    const r = registrar(AVISO_COMMITS_EN_PARTE);
    if (typeof r?.then === 'function') r.then(undefined, () => {});
  } catch {
    // un aviso que falla no cambia la lectura
  }
}

/**
 * @param {{git: Function, repos: Record<string, {ruta: string, ref: string}>, registrar?: (linea: string) => unknown}} datos
 *   `registrar` (opcional) recibe `AVISO_COMMITS_EN_PARTE`, a lo sumo una vez por lectura, cuando un repo se omitio o una red o una consulta de carpeta fallo.
 * @returns {(rango: {desdeMs: number, hastaMs: number, puntas?: Record<string, unknown>}) => Promise<object>}
 */
export function crearLectorGit({ git, repos, registrar }) {
  return async function leerCommits({ desdeMs, hastaMs, puntas } = {}) {
    const rangoValido = fechaValida(desdeMs) && fechaValida(hastaMs) && desdeMs <= hastaMs;
    if (!rangoValido || !REPOS.every((r) => configuracionValida(repos?.[r]))) return falla('FUENTE');
    const lecturas = await Promise.all(REPOS.map((repo) => leerRepo(git, repo, repos[repo], desdeMs, puntas?.[repo])));
    if (lecturas.some((l) => l.estado === 'fuente') || lecturas.every((l) => l.estado === 'omitido')) return falla('FUENTE');
    if (lecturas.some((l) => l.parcial === true)) avisar(registrar);
    const commits = lecturas.flatMap((l) => (l.estado === 'ok' ? l.registros.map(({ sha: _sha, ...c }) => c) : []));
    return Object.freeze({
      ok: true,
      valor: Object.freeze(commits.filter((c) => c.ms <= hastaMs).map((c) => Object.freeze(c))),
      puntas: Object.freeze(Object.fromEntries(REPOS.map((repo, i) => [repo, lecturas[i].punta]))),
    });
  };
}
