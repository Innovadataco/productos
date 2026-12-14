/**
 * Fuente BANDEJA: items abiertos del archivo en disco e historial de 24 h
 * leido del `git log` local de ODIN (ESPECIFICACION §3). La hora de cada evento
 * es la del commit, nunca la que escribe el item.
 */
import { abrirRegular } from './lectura.mjs';
import { parsearAbiertos, diferenciar, eventosDeCambio } from './bandeja.mjs';
import { TOPE_BANDEJA_BYTES, VENTANA_EVENTOS_MS } from './constantes.mjs';
import { ok, falla } from './resultado.mjs';

const RUTA_BANDEJA = 'BANDEJA.md';
const MAXIMO_COMMITS = 500;
const RE_LINEA_LOG = /^([0-9a-f]{40}|[0-9a-f]{64}) ([0-9]{1,12})$/;

/**
 * Lee un archivo de texto regular, sin seguir enlaces y con tope de tamano.
 * @param {unknown} archivo ruta absoluta
 * @returns {Promise<string|null>} `null` si no se puede leer con seguridad
 */
async function leerAcotado(archivo) {
  const abierto = await abrirRegular(archivo);
  if (!abierto.ok) return null;
  const { manejador, st } = abierto.valor;
  try {
    return st.size > TOPE_BANDEJA_BYTES ? null : await manejador.readFile({ encoding: 'utf8' });
  } catch {
    return null;
  } finally {
    await manejador.close().catch(() => {});
  }
}

/**
 * Items abiertos de la BANDEJA en disco.
 * @param {{archivo: string}} opciones
 */
export async function leerBandeja({ archivo } = {}) {
  const texto = await leerAcotado(archivo);
  return texto === null ? falla('FUENTE') : ok(parsearAbiertos(texto));
}

/**
 * Commits de la BANDEJA, del mas nuevo al mas viejo.
 * @returns {Promise<Array<{sha: string, ms: number}>|null>}
 */
async function listarCommits(git, repo) {
  const r = await git(repo, ['log', '--first-parent', '-n', String(MAXIMO_COMMITS), '--format=%H %ct', '--', RUTA_BANDEJA]);
  if (!r.ok) return null;
  const lineas = r.valor.split('\n').filter((l) => l !== '');
  const commits = lineas.map((l) => RE_LINEA_LOG.exec(l));
  if (commits.some((m) => m === null)) return null;
  return commits.map((m) => ({ sha: m[1], ms: Number(m[2]) * 1000 }));
}

/**
 * Primer padre de un commit; `''` si es un commit raiz; `null` si git falla.
 * @returns {Promise<string|null>}
 */
async function primerPadre(git, repo, sha) {
  const r = await git(repo, ['rev-list', '--parents', '-n', '1', sha, '--']);
  const partes = r.ok ? r.valor.trim().split(' ') : [];
  return partes[0] === sha ? (partes[1] ?? '') : null;
}

/**
 * Texto de la BANDEJA en una revision. Vacio solo si de verdad no hay archivo
 * (la revision es un commit raiz o su arbol no lo tiene); cualquier otra falla
 * de git es `null`.
 * @returns {Promise<string|null>}
 */
async function textoEn(git, repo, revision) {
  if (revision === '') return '';
  const arbol = await git(repo, ['ls-tree', '--name-only', revision, '--', RUTA_BANDEJA]);
  if (!arbol.ok) return null;
  if (arbol.valor.trim() === '') return '';
  const r = await git(repo, ['show', `${revision}:${RUTA_BANDEJA}`]);
  if (!r.ok) return null;
  return Buffer.byteLength(r.valor, 'utf8') > TOPE_BANDEJA_BYTES ? null : r.valor;
}

/**
 * Eventos MENSAJE y CIERRE de las ultimas 24 h.
 * @param {{git: Function, repo: string, ahoraMs: number}} opciones
 */
export async function leerHistorial({ git, repo, ahoraMs } = {}) {
  const commits = await listarCommits(git, repo);
  if (commits === null) return falla('FUENTE');
  const desde = ahoraMs - VENTANA_EVENTOS_MS;
  const eventos = [];
  for (const { sha, ms } of commits.filter((c) => c.ms >= desde && c.ms <= ahoraMs)) {
    const padre = await primerPadre(git, repo, sha);
    const antes = padre === null ? null : await textoEn(git, repo, padre);
    const despues = await textoEn(git, repo, sha);
    if (antes === null || despues === null) return falla('FUENTE');
    const cambio = diferenciar(parsearAbiertos(antes), parsearAbiertos(despues));
    for (const e of eventosDeCambio(cambio)) eventos.push({ ...e, ms });
  }
  return ok(eventos);
}
