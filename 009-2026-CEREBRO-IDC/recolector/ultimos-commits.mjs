/**
 * El ULTIMO commit de `origin/main` por carpeta de proyecto del monitor (`CARPETA_PROYECTO_MONITOR`: los cinco productos de la foto y [010] Vigia Social), SIN ventana de tiempo. Solo lo usa la ETAPA del monitor
 * (`monitor-etapas.mjs`): no toca los eventos, el pulso, la foto ni `en_revision`, que siguen leyendo los commits de 24 h de `fuente-commits.mjs`.
 *
 * - Cuenta todo commit que TOQUE la carpeta (filtro de ruta de git), no solo si es la primera que toca el commit (defecto B3 de la atribucion por primera carpeta).
 * - Sin commits de auto-sync (el criterio de `fuente-commits.mjs`) y sin commits con fecha futura (`ms > ahoraMs`).
 * - Una carpeta que no existe en main es «sin commit»: no falla la corrida (la de 010 no existe en main hasta su primer commit).
 * - Costo: la salida cruda (las horas de cada carpeta) se guarda por la PUNTA (sha) de main. Con la misma punta no se vuelve a ejecutar git; y si quien llama ya conoce
 *   la punta (la que leyo `fuente-commits.mjs` en la misma corrida), ni siquiera se lee la punta. Lo futuro se descarta al servir, no al guardar: un commit con la hora adelantada
 *   vale cuando llega su hora, sin volver a leer. Un solo lugar guardado (la punta mas reciente): una punta nueva reemplaza a la anterior.
 * - Solo git por la puerta unica (`git.mjs`, inyectada): este modulo no importa `child_process`.
 *
 * Limite declarado: por carpeta se miran los ultimos `TOPE_POR_CARPETA` commits que la tocan; si todos fueran de auto-sync o futuros, la carpeta queda sin commit.
 */
import { CARPETA_PROYECTO_MONITOR, SEGUNDO_MS } from './constantes.mjs';
import { configuracionValida, leerPunta, esAutoSync, RE_SHA } from './fuente-commits.mjs';
import { ok, falla } from './resultado.mjs';
import { fechaValida } from './tiempo.mjs';

/** Commits de una carpeta que se miran, del mas nuevo al mas viejo de la cadena de main. */
export const TOPE_POR_CARPETA = 40;
/** Fin de registro de `git log -z`: git no admite un NUL dentro de un asunto, asi que un asunto no puede forjar un registro. */
const FIN_DE_REGISTRO = '\0';
/**
 * Ancho al que se recorta el asunto que se pide a git (`%<(N,trunc)`): un asunto enorme no revienta el tope de salida de `git.mjs`. Solo hace falta el
 * principio, para el criterio de auto-sync (`esAutoSync` mira el prefijo `auto-sync`).
 */
const ANCHO_ASUNTO = 80;
const FORMATO = `--format=%H%x09%ct%x09%<(${ANCHO_ASUNTO},trunc)%s`;
/** El asunto es lo que sigue a la hora, sea cual sea: `.` no acepta CR, U+2028 ni U+2029 y descartaria el commit en silencio. */
const RE_REGISTRO = /^[0-9a-f]{40,64}\t([0-9]{1,12})\t([\s\S]*)$/;
/** Forma de una carpeta de producto (`NNN-AAAA-NOMBRE`): una lista con otra forma (una ruta, una opcion de git) no se consulta. */
const RE_CARPETA = /^[0-9]{3}-[0-9]{4}-[A-Z0-9-]+$/;
const REPO = 'codigo';

/** @returns {number[]|null} las horas (ms) de los commits de la salida de `git log` que no son de auto-sync; `null` si git falla */
async function horasDe(git, ruta, punta, carpeta) {
  const r = await git(ruta, ['log', '-z', '--first-parent', '-n', String(TOPE_POR_CARPETA), FORMATO, punta, '--', carpeta]);
  if (r?.ok !== true || typeof r.valor !== 'string') return null;
  const horas = [];
  for (const registro of r.valor.split(FIN_DE_REGISTRO)) {
    const m = RE_REGISTRO.exec(registro);
    if (m !== null && !esAutoSync(m[2])) horas.push(Number(m[1]) * SEGUNDO_MS);
  }
  return horas;
}

/** @returns {Promise<Map<string, number[]>|null>} las horas por carpeta; `null` si git falla en cualquiera (no se publica una etapa a medias) */
async function leerHoras(git, ruta, punta, carpetas) {
  const lecturas = await Promise.all(carpetas.map((c) => horasDe(git, ruta, punta, c)));
  return lecturas.some((h) => h === null) ? null : new Map(carpetas.map((c, i) => [c, lecturas[i]]));
}

/** El commit mas reciente de cada carpeta que no sea futuro, con la forma de un commit del lector (repo `codigo`, sin auto-sync). */
function elegir(horas, ahoraMs) {
  const elegidos = [];
  for (const [carpeta, lista] of horas) {
    const vigentes = lista.filter((ms) => ms <= ahoraMs);
    if (vigentes.length > 0) elegidos.push({ repo: REPO, carpeta, ms: Math.max(...vigentes), autoSync: false });
  }
  return elegidos;
}

/**
 * @param {{git: Function, repo: {ruta: string, ref: string}, carpetas?: string[]}} datos `git` es la puerta de `git.mjs`; `repo` el de codigo con `origin/main`
 * @returns {(ahoraMs: number, contexto?: {punta?: string|null}) => Promise<Readonly<{ok: true, valor: Array<{repo: 'codigo', carpeta: string, ms: number, autoSync: false}>}|{ok: false, codigo: 'FUENTE'}>>}
 *   `punta`: el sha de main que ya conoce quien llama (si no tiene forma de sha, se lee de git). Nunca lanza.
 */
export function crearUltimosCommits({ git, repo, carpetas = Object.keys(CARPETA_PROYECTO_MONITOR) }) {
  const lista = [...new Set(carpetas.filter((c) => typeof c === 'string' && RE_CARPETA.test(c)))];
  let memoria = null;
  return async function leerUltimosCommits(ahoraMs, { punta = null } = {}) {
    try {
      if (!fechaValida(ahoraMs) || !configuracionValida(repo)) return falla('FUENTE');
      const actual = typeof punta === 'string' && RE_SHA.test(punta) ? punta : await leerPunta(git, repo);
      if (actual === null) return falla('FUENTE');
      if (memoria === null || memoria.punta !== actual) {
        const horas = await leerHoras(git, repo.ruta, actual, lista);
        if (horas === null) return falla('FUENTE');
        memoria = { punta: actual, horas };
      }
      return ok(elegir(memoria.horas, ahoraMs));
    } catch {
      return falla('FUENTE');
    }
  };
}
