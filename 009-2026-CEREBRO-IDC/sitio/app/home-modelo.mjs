// @ts-check
/**
 * Logica pura del Home: hora de Bogota, saludo, fecha, cifras, resumen de proyectos y «Continuar».
 * Sin DOM, sin reloj y sin red. Nada se finge: lo que falta o no vale queda vacio, `null` o «sin dato».
 */
import { MS_MINUTO, DESFASE_BOGOTA_H } from './hora.mjs';
import { ESTADOS_PROYECTO, porFecha } from './monitor-modelo.mjs';
import { tableroPorId } from './tableros.mjs';

/** Lo que se muestra cuando una cifra no existe o no vale. */
export const SIN_DATO = 'sin dato';
/** Lo que se muestra hasta que llega la primera lectura. */
export const CARGANDO = 'cargando';
/** Tipos de estado de los datos del Home: antes de la primera lectura, con dato y sin dato. */
export const ESTADO_DATOS = Object.freeze({ CARGANDO: 'cargando', DATO: 'dato', SIN_DATO: 'sin-dato' });
const AVISO_SIN_DATO = 'Sin datos del monitor: no se pudo leer.';
const AVISO_CON_DATO = 'Datos del monitor al día.';
/** Filas de proyectos que muestra el Home. */
export const TOPE_FILAS = 4;

const MIN_HORA = 60;
const HORAS_DIA = 24;
const DIAS = Object.freeze(['DOMINGO', 'LUNES', 'MARTES', 'MIÉRCOLES', 'JUEVES', 'VIERNES', 'SÁBADO']);
const MESES = Object.freeze([
  'ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE',
]);
/** Tramos del saludo (G5): desde esa hora y hasta la siguiente; antes de la primera es de noche. */
const TRAMOS = Object.freeze([
  Object.freeze({ desde: 5, texto: 'Buenos días, Dirección.' }),
  Object.freeze({ desde: 12, texto: 'Buenas tardes, Dirección.' }),
  Object.freeze({ desde: 19, texto: 'Buenas noches, Dirección.' }),
]);
/** La noche es el ultimo tramo (desde las 19 h) y tambien lo que queda antes del primero. */
const SALUDO_NOCHE = TRAMOS[TRAMOS.length - 1].texto;
/** Estados de proyecto en el orden de las filas del Home (G6). */
const ORDEN_ESTADOS = Object.freeze(ESTADOS_PROYECTO.map((e) => e.valor));
const CONTINUABLES = Object.freeze(['operacion', 'mapa']);

/** @param {number} n @returns {string} */
const dos = (n) => String(n).padStart(2, '0');

/**
 * Partes de la hora de Bogota con aritmetica fija de -5 h (como hora.mjs), sin formateadores de zona.
 * @param {unknown} ahoraMs instante en ms UTC
 * @returns {Readonly<{diaSemana: number, dia: number, mes: number, hora: number, minuto: number}> | null} null si no es un instante valido
 */
export function partesBogota(ahoraMs) {
  if (typeof ahoraMs !== 'number' || !Number.isFinite(ahoraMs)) return null;
  const local = new Date(ahoraMs - DESFASE_BOGOTA_H * MIN_HORA * MS_MINUTO);
  if (Number.isNaN(local.getTime())) return null;
  return Object.freeze({
    diaSemana: local.getUTCDay(), dia: local.getUTCDate(), mes: local.getUTCMonth(), hora: local.getUTCHours(), minuto: local.getUTCMinutes(),
  });
}

/**
 * @param {unknown} hora hora de Bogota, entero de 0 a 23
 * @returns {string} el saludo, o texto vacio si la hora no vale
 */
export function saludo(hora) {
  if (typeof hora !== 'number' || !Number.isInteger(hora) || hora < 0 || hora >= HORAS_DIA) return '';
  const tramo = [...TRAMOS].reverse().find((t) => hora >= t.desde);
  return tramo === undefined ? SALUDO_NOCHE : tramo.texto;
}

/**
 * @param {unknown} ahoraMs instante en ms UTC
 * @returns {string} p. ej. `JUEVES 17 DE DICIEMBRE · 10:22`; texto vacio si el instante no vale
 */
export function fechaBogota(ahoraMs) {
  const p = partesBogota(ahoraMs);
  if (p === null) return '';
  return `${DIAS[p.diaSemana]} ${p.dia} DE ${MESES[p.mes]} · ${dos(p.hora)}:${dos(p.minuto)}`;
}

/**
 * @param {unknown} n
 * @returns {string} el entero no negativo como texto, o «sin dato»
 */
export function cifra(n) {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? String(n) : SIN_DATO;
}

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const esObjeto = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {unknown} v @returns {string} */
const textoDe = (v) => (typeof v === 'string' ? v : '');

/** @param {unknown} p @returns {{id: string, codigo: string, titulo: string, estado: string, fecha: string} | null} el proyecto normalizado, o null si no vale */
function normalizar(p) {
  if (!esObjeto(p) || typeof p.estado !== 'string' || !ORDEN_ESTADOS.includes(p.estado)) return null;
  return { id: textoDe(p.id), codigo: textoDe(p.codigo), titulo: textoDe(p.titulo), estado: p.estado, fecha: textoDe(p.fecha) };
}

/**
 * Filas del Home (G6): EN_CURSO primero y, si faltan, ESPERA, EN_PAUSA y CERRADO en ese orden; dentro de cada estado,
 * fecha mas reciente y luego id. El conteo cubre TODOS los proyectos; un estado desconocido no cuenta.
 * @param {unknown} proyectos
 * @param {number} [tope]
 * @returns {Readonly<{filas: readonly Readonly<{codigo: string, titulo: string, estado: string}>[], conteo: Readonly<Record<string, number>>}> | null} null si no es un arreglo
 */
export function resumenProyectos(proyectos, tope = TOPE_FILAS) {
  if (!Array.isArray(proyectos)) return null;
  const validos = proyectos.map(normalizar).filter((p) => p !== null);
  const limite = Number.isInteger(tope) && tope >= 0 ? tope : TOPE_FILAS;
  const ordenados = ORDEN_ESTADOS.flatMap((estado) => validos.filter((p) => p.estado === estado).sort(porFecha));
  const conteo = Object.fromEntries(ORDEN_ESTADOS.map((e) => [e, validos.filter((p) => p.estado === e).length]));
  const filas = ordenados.slice(0, limite).map((p) => Object.freeze({ codigo: p.codigo, titulo: p.titulo, estado: p.estado }));
  return Object.freeze({ filas: Object.freeze(filas), conteo: Object.freeze(conteo) });
}

/**
 * @param {unknown} ultimo
 * @returns {Readonly<{href: string, texto: string}> | null} el enlace «Continuar en ...», o null si el valor no es 'operacion' ni 'mapa'
 */
export function textoContinuar(ultimo) {
  if (typeof ultimo !== 'string' || !CONTINUABLES.includes(ultimo)) return null;
  const tablero = tableroPorId(ultimo);
  return tablero === null ? null : Object.freeze({ href: tablero.href, texto: `Continuar en ${tablero.texto}` });
}

/**
 * UNICO punto del Home que lee la propiedad de `contadores` heredada del modelo del Mapa (monitor-modelo.mjs) para las
 * decisiones que espera Direccion, y la traduce a `decide`. Ningun otro modulo del Home la nombra.
 * @param {unknown} monitor monitor ya validado (`leerMonitor`)
 * @returns {Readonly<{decide: unknown, trabajando: unknown}> | null} null si no hay contadores; cada cifra se valida al pintarla
 */
export function cifrasDeMonitor(monitor) {
  const contadores = esObjeto(monitor) ? monitor.contadores : null;
  if (!esObjeto(contadores)) return null;
  return Object.freeze({ decide: contadores.decideJelk, trabajando: contadores.trabajando });
}

/**
 * @param {unknown} n
 * @param {string} uno frase con N = 1
 * @param {string} varios frase con cualquier otro N
 * @param {string} rotulo lo que se antepone cuando no hay cifra
 * @returns {Readonly<{antes: string, despues: string}>}
 */
function parteLinea(n, uno, varios, rotulo) {
  if (cifra(n) === SIN_DATO) return Object.freeze({ antes: rotulo, despues: '' });
  return Object.freeze({ antes: '', despues: n === 1 ? uno : varios });
}

/**
 * Lo que va antes y despues de cada cifra de la linea del Home (M4): concuerda en numero («1 decision espera por
 * Direccion · 1 sesion trabajando») y, sin dato, se lee «Decisiones por Direccion: sin dato · Sesiones trabajando: sin dato».
 * @param {unknown} decide
 * @param {unknown} trabajando
 * @returns {Readonly<{decide: Readonly<{antes: string, despues: string}>, trabajando: Readonly<{antes: string, despues: string}>}>}
 */
export function frasesLinea(decide, trabajando) {
  return Object.freeze({
    decide: parteLinea(decide, ' decisión espera por Dirección', ' decisiones esperan por Dirección', 'Decisiones por Dirección: '),
    trabajando: parteLinea(trabajando, ' sesión trabajando', ' sesiones trabajando', 'Sesiones trabajando: '),
  });
}

/**
 * Aviso para el lector de pantalla (M3): solo cuando los datos pasan a «sin dato» o vuelven; la carga inicial y lo igual callan.
 * @param {unknown} anterior tipo de estado previo (`ESTADO_DATOS`)
 * @param {unknown} nuevo tipo de estado nuevo
 * @returns {string} el aviso, o texto vacio si no hay nada que decir
 */
export function anuncioDeCambio(anterior, nuevo) {
  if (anterior === nuevo) return '';
  if (nuevo === ESTADO_DATOS.SIN_DATO) return AVISO_SIN_DATO;
  if (nuevo === ESTADO_DATOS.DATO && anterior === ESTADO_DATOS.SIN_DATO) return AVISO_CON_DATO;
  return '';
}
