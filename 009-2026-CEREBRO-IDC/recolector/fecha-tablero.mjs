/**
 * La `fecha` de cada fila del TABLERO (monitor-6): el dia del ULTIMO CAMBIO REAL de su linea, segun `git blame` de la rama main del repo de ODIN (opcion `--odin`, archivo `TABLERO.md`),
 * en lugar de la fecha que la celda Estado diga. Solo lee, y solo por la puerta unica a git (`git.mjs`, inyectada): este modulo no importa `child_process`.
 *
 * - UN solo blame del archivo por punta de main (no por fila), guardado en memoria en UN solo lugar (una punta nueva reemplaza a la anterior). Si quien llama ya conoce la punta
 *   (la que leyo `fuente-commits.mjs` en la misma corrida), ni siquiera se lee. Antes del blame se mide el archivo en main (`ls-tree -l`): pasado `TOPE_ARCHIVO_BLAME_BYTES` no se blamea.
 * - La linea del disco se empareja con la de main por CONTENIDO EXACTO (sin el `\r` final). Una linea que main no tiene (editada y aun sin commit) toma la fecha de modificacion
 *   del archivo en disco. Una linea repetida en main toma la fecha mas reciente.
 * - Si blame falla (sin repo, sin main, sin el archivo, tope de salida o de tiempo, salida ilegible) NO se lanza ni se corta la corrida: queda la fecha de la celda, como antes, y
 *   la corrida deja la linea fija `AVISO_FECHA_BLAME` (sin rutas ni textos). Una falla se recuerda por punta `REINTENTO_BLAME_MS`: ni llamadas ni avisos de mas.
 * - La salida de git se lee con LISTA BLANCA: solo la hora numerica del autor (`author-time`, la primera vez que aparece por commit) y las lineas de contenido, que van tras un tabulador;
 *   autor, correo, resumen, nombre de archivo y todo lo demas se descarta sin leerse. Solo sale AAAA-MM-DD (dia de Bogota): jamas un autor, un sha, un resumen ni el texto de una linea.
 * - Una fecha futura, anterior al anio 2000 o invalida se descarta (queda la de la celda). Las filas INV no se tocan: no publican fecha (B-5).
 *
 * Limites declarados: el blame es de main de ODIN, pero el disco puede estar en otra rama; un commit que reformatea todo el TABLERO le pone su fecha a todas las lineas;
 * cada corrida lee la punta de main (una llamada barata) si quien llama no la da.
 */
import { configuracionValida, leerPunta, RE_SHA } from './fuente-commits.mjs';
import { fechaValida, generada } from './tiempo.mjs';
import { FORMATOS_FECHA } from '../sitio/esquema/fecha-bogota.mjs';
import { TOPE_BANDEJA_BYTES, MINUTO_MS, SEGUNDO_MS } from './constantes.mjs';

/** El archivo del que sale la fecha, dentro del repo de ODIN. */
export const ARCHIVO_TABLERO_ODIN = 'TABLERO.md';
/** La unica linea de log de una falla del blame: fija, sin rutas ni textos. */
export const AVISO_FECHA_BLAME = 'aviso: fecha del tablero por blame no disponible';
/** Tamano maximo del TABLERO.md de main que se blamea (el doble de lo que el recolector lee del disco): mas grande, no se blamea. */
export const TOPE_ARCHIVO_BLAME_BYTES = 2 * TOPE_BANDEJA_BYTES;
/** Tras una falla del blame con una punta, no se vuelve a intentar con esa punta antes de este plazo. */
export const REINTENTO_BLAME_MS = 5 * MINUTO_MS;
/** Lineas de tabla distintas que se guardan por punta como mucho (mas, y el blame se tiene por fallido). */
const TOPE_LINEAS_GUARDADAS = 3 * 2 ** 13;

const RE_CABECERA = /^([0-9a-f]{40,64}) [0-9]{1,9} [0-9]{1,9}(?: [0-9]{1,9})?$/;
const RE_HORA_AUTOR = /^author-time ([0-9]{1,12})$/;
/** La salida de `ls-tree -l`: modo, `blob`, sha, tamano y tabulador. */
const RE_ARBOL = /^[0-7]{6} blob [0-9a-f]{40,64} +([0-9]{1,12})\t/;
const RE_CR_FINAL = /\r$/;

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const sinCr = (linea) => linea.replace(RE_CR_FINAL, '');

/** @returns {string|null} el dia de Bogota (AAAA-MM-DD) de un instante valido que no es futuro ni anterior al anio 2000; si no, `null` */
function diaDe(ms, ahoraMs) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0 || ms > ahoraMs) return null;
  const dia = generada(ms).slice(0, 10);
  return FORMATOS_FECHA.fecha(dia) ? dia : null;
}

/**
 * Lee la salida `--porcelain` de blame con lista blanca. Una linea de cabecera (sha, linea original y final) abre el registro de un commit; de su metadato solo importa
 * `author-time`; la linea de contenido empieza con un tabulador y cierra el registro. En el modo porcelain el metadato de un commit sale UNA vez y las lineas siguientes del
 * mismo commit solo traen la cabecera.
 * @param {string} salida
 * @returns {Map<string, number|null>|null} contenido de cada linea de tabla -> hora del autor en ms (la mas reciente si se repite; `null` si el commit no trae hora valida); `null` si no hay ninguna
 */
function leerBlame(salida) {
  const horas = new Map();
  const lineas = new Map();
  let actual = null;
  for (const l of salida.split('\n')) {
    if (l.startsWith('\t')) {
      const contenido = sinCr(l.slice(1));
      if (actual !== null && contenido.trimStart().startsWith('|')) {
        if (lineas.size >= TOPE_LINEAS_GUARDADAS && !lineas.has(contenido)) return null;
        const ms = horas.get(actual) ?? null;
        const previa = lineas.get(contenido);
        lineas.set(contenido, previa === undefined || (ms !== null && (previa === null || ms > previa)) ? ms : previa);
      }
      actual = null;
      continue;
    }
    const cabecera = RE_CABECERA.exec(l);
    if (cabecera !== null) {
      actual = cabecera[1];
      continue;
    }
    const hora = actual === null || horas.has(actual) ? null : RE_HORA_AUTOR.exec(l);
    if (hora !== null) horas.set(actual, Number(hora[1]) * SEGUNDO_MS);
  }
  return lineas.size === 0 ? null : lineas;
}

/** @returns {Promise<Map<string, number|null>|null>} el blame de `TABLERO.md` en `punta`, o `null` si el archivo no esta, pasa del tope o git falla */
async function blamear(git, repo, punta) {
  const medida = await git(repo.ruta, ['ls-tree', '-l', punta, '--', ARCHIVO_TABLERO_ODIN]);
  const tamano = medida?.ok === true && typeof medida.valor === 'string' ? RE_ARBOL.exec(medida.valor) : null;
  if (tamano === null || Number(tamano[1]) > TOPE_ARCHIVO_BLAME_BYTES) return null;
  const r = await git(repo.ruta, ['blame', '--porcelain', '--no-textconv', punta, '--', ARCHIVO_TABLERO_ODIN]);
  return r?.ok === true && typeof r.valor === 'string' ? leerBlame(r.valor) : null;
}

/**
 * @param {{git: Function, repo: {ruta: string, ref: string}, registrar?: (linea: string) => void}} datos `git` es la puerta de `git.mjs`; `repo` el de ODIN con `main`;
 *   `registrar` recibe la linea fija del aviso
 * @returns {{fechar: (filas: unknown, contexto?: {ahoraMs?: number, mtimeMs?: number|null, punta?: string|null}) => Promise<object[]>}}
 *   `fechar` da las filas del parser (con `conLinea`) con `fecha` del blame y SIN el campo interno `linea`. Nunca lanza.
 */
export function crearFechadorTablero({ git, repo, registrar = () => {} }) {
  let memoria = null;
  /** @returns {null} deja la linea fija en el log (el log no corta la corrida) y devuelve `null`, «sin blame» */
  const avisar = () => {
    try { registrar(AVISO_FECHA_BLAME); } catch { /* el log no corta la corrida */ }
    return null;
  };

  /** @returns {Promise<Map<string, number|null>|null>} el mapa de la punta de main (con la memoria de una entrada), o `null` si no se puede */
  async function mapaDeMain(ahoraMs, puntaDada) {
    try {
      if (!configuracionValida(repo)) return avisar();
      const punta = typeof puntaDada === 'string' && RE_SHA.test(puntaDada) ? puntaDada : await leerPunta(git, repo);
      if (punta === null) return avisar();
      if (memoria !== null && memoria.punta === punta && (memoria.mapa !== null || ahoraMs - memoria.desde < REINTENTO_BLAME_MS)) return memoria.mapa;
      const mapa = await blamear(git, repo, punta);
      memoria = { punta, mapa, desde: ahoraMs };
      return mapa ?? avisar();
    } catch {
      return avisar();
    }
  }

  return {
    async fechar(filas, { ahoraMs, mtimeMs = null, punta = null } = {}) {
      const entrada = Array.isArray(filas) ? filas.filter(esObjeto) : [];
      const paraFechar = (f) => f.area !== 'INV' && typeof f.linea === 'string';
      const mapa = entrada.some(paraFechar) && fechaValida(ahoraMs) ? await mapaDeMain(ahoraMs, punta) : null;
      return entrada.map(({ linea, ...fila }) => {
        if (mapa === null || !paraFechar({ ...fila, linea })) return fila;
        const claveLinea = sinCr(linea);
        const dia = diaDe(mapa.has(claveLinea) ? mapa.get(claveLinea) : mtimeMs, ahoraMs);
        return dia === null ? fila : { ...fila, fecha: dia };
      });
    },
  };
}
