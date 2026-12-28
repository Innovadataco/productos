// @ts-check
/**
 * Contenido de cada caja del grafo (FORMA §9b.2 y §9b.2b), sacado de la foto: estado, línea 2 (su última acción
 * real y «desde hace {x}») y texto completo. Una caja sin su línea 2 real es un defecto, no un estado: todos los
 * casos sin dato tienen su propio texto. Puro: el reloj entra por parámetro.
 */
import { ESTADO_ROL, FIJOS, FRASE_REPO } from './textos.mjs';
import { tsDeHora, nombreCaja } from './grafo-eventos.mjs';
import { itemsDecide, ultimoItem, sinTitulos } from './grafo-bandeja.mjs';
import { duracion } from './grafo-texto.mjs';
import { estadoTarea } from './tareas-monitor.mjs';

/**
 * @typedef {Readonly<{
 *   foto: Record<string, any>, generadaMs: number, ahoraMs: number,
 *   flujo: ReadonlyArray<import('./grafo-eventos.mjs').FlujoEvento>,
 *   items: ReadonlyArray<import('./grafo-bandeja.mjs').ItemBandeja>,
 *   programadas?: ReadonlyArray<object> | null,
 * }>} Contexto
 */
/**
 * @typedef {Readonly<{
 *   estado: {texto: string, color: string}, linea2: string, completo: string, desde: string | null, ts: number | null,
 *   titulo?: string, items?: ReadonlyArray<object>, filas?: ReadonlyArray<readonly [string, string]>,
 * }>} Nucleo
 */

const SIN_ACCION = 'sin acción registrada';
const SIN_DATO_TAREA = 'sin dato';
const CELDAS_TAREA = Object.freeze({
  OK: celdaFija('OK', 'c-verde'), FALLA: celdaFija('FALLA', 'c-rojo'), SIN_DATO: celdaFija('SIN DATO', 'c-gris'),
});
const SIN_LLAMADAS = 'sin llamadas recientes';
const SIN_DESPLIEGUE = 'sin despliegue en las últimas 24 h';
const SIN_COMMITS = 'sin commits en las últimas 24 h';
const INVERSIONES = 'Despliegues de Inversiones: sin fuente confiable.';
const NADA_ESPERA = 'Nada espera a Dirección.';
const SIN_TITULOS = 'sin dato: la foto ya no trae los títulos de la BANDEJA';
const SIN_DATO_ESTADO = { texto: 'SIN DATO', color: 'c-gris' };

/** @param {string} texto @param {string} color */
function celdaFija(texto, color) { return Object.freeze({ texto, color }); }
/** @param {string} texto @param {string} color */
const celda = (texto, color) => ({ texto, color });

/** «{texto} · desde hace {x}», o solo el texto si no hay instante. @param {string} texto @param {number | null} ts @param {Contexto} c */
const conDesde = (texto, ts, c) => (ts === null ? texto : `${texto} · desde hace ${duracion(c.ahoraMs - ts)}`);
/** @param {number | null} ts @param {Contexto} c */
const desdeDe = (ts, c) => (ts === null ? null : duracion(c.ahoraMs - ts));

const EXPLICA_DEDUCIDO = 'Se dedujo de la carpeta de su proyecto: la sesión no declaró su rol.';

/** Tipos de evento que son una acción del agente: lo que dice su línea 2. */
const ACCIONES = new Set(['SESION', 'SESION_MSG', 'INTEGRACION']);

/** El evento más nuevo (la foto va de más nuevo a más viejo) que es una acción del agente. @param {Record<string, any>} foto @param {string} id */
const ultimoEvento = (foto, id) => (foto.eventos ?? []).find((/** @type {any} */ e) => e.de === id && ACCIONES.has(e.tipo));

/**
 * Rol con sesión: su estado y su última actividad (hora y antigüedad); la herramienta del último evento suyo, si
 * la trae, va al panel. El texto de la acción no viaja. El rol deducido se dice solo en el panel.
 * @param {string} id @param {Contexto} c @returns {Nucleo}
 */
export function cajaRol(id, c) {
  const n = c.foto.nodos[id];
  const estado = ESTADO_ROL.get(n.estado) ?? celda('SIN DATO', 'c-gris');
  const deducido = n.rol_deducido ? [['Rol deducido', EXPLICA_DEDUCIDO]] : [];
  if (n.ultima_hora === null) return { estado, linea2: SIN_ACCION, completo: SIN_ACCION, desde: null, ts: null, filas: deducido };
  const ts = tsDeHora(n.ultima_hora, c.generadaMs);
  const herramienta = ultimoEvento(c.foto, id)?.herramienta;
  const filas = [...(typeof herramienta === 'string' ? [['Herramienta', herramienta]] : []), ...deducido];
  const linea = `última actividad ${n.ultima_hora}`;
  return { estado, linea2: conDesde(linea, ts, c), completo: linea, desde: desdeDe(ts, c), ts, filas };
}

/**
 * Tarea programada (Auditoría, Parte diario): «OK · última hh:mm» o «FALLA · última hh:mm» según `programadas` de monitor.json (la foto
 * cerebro-2 no trae la corrida y su estado se ignora); «sin dato» si no hay corrida o el monitor no se leyó. La fecha completa va en `completo`.
 * @param {string} id @param {Contexto} c @returns {Nucleo}
 */
export function cajaTarea(id, c) {
  const t = estadoTarea(id, c.programadas);
  const estado = CELDAS_TAREA[t.estado];
  if (t.estado === 'SIN_DATO') return { estado, linea2: SIN_DATO_TAREA, completo: SIN_DATO_TAREA, desde: null, ts: null };
  const linea2 = `${t.estado} · última ${t.hora}`;
  return { estado, linea2, completo: `${t.estado} · última ${t.fecha} ${t.hora}`, desde: desdeDe(t.ultimaMs, c), ts: t.ultimaMs };
}

/**
 * CEO IDC: con sesión (acción en el nodo) se muestra como las demás cajas de agentes (FORMA v0.28 §9c(a));
 * sin ella (SIN DATO) su línea 2 es el último ítem suyo en la BANDEJA, sin inferir estado.
 * @param {Contexto} c @returns {Nucleo}
 */
export function cajaCeo(c) {
  if (c.foto.nodos.ceo_idc.ultima_hora !== null) return cajaRol('ceo_idc', c);
  const estado = ESTADO_ROL.get(c.foto.nodos.ceo_idc.estado) ?? celda('SIN DATO', 'c-gris');
  const item = ultimoItem(c.items, 'ceo_idc');
  if (item === null) return { estado, linea2: 'sin ítems del CEO IDC en la BANDEJA', completo: 'sin ítems del CEO IDC en la BANDEJA', desde: null, ts: null };
  const texto = `último ítem en BANDEJA: ${item.ruta}`;
  return { estado, linea2: conDesde(texto, item.ts, c), completo: texto, desde: desdeDe(item.ts, c), ts: item.ts };
}

/**
 * Integración lateral: su última llamada.
 * @param {string} id @param {Contexto} c @returns {Nucleo}
 */
export function cajaIntegracion(id, c) {
  const n = c.foto.nodos[id];
  const estado = n.estado === 'USADA' ? celda('USADA', 'c-verde') : celda('SIN USO', 'c-gris');
  if (n.ultima_hora === null) return { estado, linea2: SIN_LLAMADAS, completo: SIN_LLAMADAS, desde: null, ts: null };
  const ts = tsDeHora(n.ultima_hora, c.generadaMs);
  const linea = `última llamada ${n.ultima_hora}`;
  return { estado, linea2: conDesde(linea, ts, c), completo: linea, desde: desdeDe(ts, c), ts };
}

/**
 * ODIN · BANDEJA: abiertos y el último ítem.
 * @param {Contexto} c @returns {Nucleo}
 */
export function cajaBandeja(c) {
  const n = c.foto.cabecera.bandeja_abiertos;
  if (n === 0) return { estado: FIJOS.bandejaNodoAlDia, linea2: 'sin ítems abiertos', completo: 'sin ítems abiertos', desde: null, ts: null };
  const estado = celda(`${n} ABIERTO${n === 1 ? '' : 'S'}`, 'c-ambar');
  const item = ultimoItem(c.items);
  if (item === null) return { estado, linea2: 'ítems abiertos sin texto disponible', completo: 'ítems abiertos sin texto disponible', desde: null, ts: null };
  const texto = item.ruta;
  return { estado, linea2: conDesde(texto, item.ts, c), completo: texto, desde: desdeDe(item.ts, c), ts: item.ts };
}

/**
 * GitHub · CI: commits de hoy y el último commit (asunto, repo, hora). Sin checks: no hay fuente.
 * @param {Contexto} c @returns {Nucleo}
 */
export function cajaGithub(c) {
  const n = c.foto.nodos.github.commits_hoy;
  const estado = n === 0 ? FIJOS.githubSin : celda(n === 1 ? '1 COMMIT HOY' : `${n} COMMITS HOY`, 'c-verde');
  const ev = c.flujo.find((e) => e.tipo === 'COMMIT');
  if (ev === undefined) return { estado, linea2: SIN_COMMITS, completo: SIN_COMMITS, desde: null, ts: null };
  const texto = `${ev.primera} · ${FRASE_REPO.get(String(ev.repo)) ?? ''}`;
  return { estado, linea2: conDesde(texto, ev.ts, c), completo: ev.completo, desde: desdeDe(ev.ts, c), ts: ev.ts };
}

/** @param {{estado: string, arriba: number, total: number}} p */
function estadoProduccion(p) {
  if (p.estado === 'CAIDO') return celda('CAÍDO', 'c-rojo');
  if (p.estado === 'DEGRADADO') return celda('DEGRADADO', 'c-ambar');
  return celda(`SANO · ${p.arriba}/${p.total}`, 'c-verde');
}

/**
 * SHIP · Producción: el último despliegue.
 * @param {Contexto} c @returns {Nucleo}
 */
export function cajaProduccion(c) {
  const estado = estadoProduccion(c.foto.nodos.produccion);
  const filas = /** @type {const} */ ([['Inversiones', INVERSIONES]]);
  const ev = c.flujo.find((e) => e.tipo === 'DESPLIEGUE');
  if (ev === undefined) return { estado, linea2: SIN_DESPLIEGUE, completo: SIN_DESPLIEGUE, desde: null, ts: null, filas };
  return { estado, linea2: conDesde(String(ev.texto), ev.ts, c), completo: String(ev.texto), desde: desdeDe(ev.ts, c), ts: ev.ts, filas };
}

/**
 * Lo que esperan a Dirección, en el panel de MISIÓN y de DIRECCIÓN.
 * @param {Contexto} c
 */
function pendientes(c) {
  const lista = itemsDecide(c.items);
  const items = lista.map((i) => ({ titulo: i.titulo, sub: i.hace === null ? i.ruta : `${i.ruta} · hace ${i.hace}`, cuerpo: i.cuerpo }));
  return { lista, items };
}

/**
 * MISIÓN · Esperan a Dirección: un ítem a la vista (el más viejo) y el resto en el panel.
 * @param {Contexto} c @returns {Nucleo}
 */
export function cajaMision(c) {
  const { lista, items } = pendientes(c);
  if (sinTitulos(c.items)) {
    return { estado: SIN_DATO_ESTADO, linea2: SIN_TITULOS, completo: SIN_TITULOS, desde: null, ts: null, titulo: 'MISIÓN · ESPERAN A DIRECCIÓN', items };
  }
  if (lista.length === 0) {
    return { estado: FIJOS.bandejaNodoAlDia, linea2: NADA_ESPERA, completo: NADA_ESPERA, desde: null, ts: null, titulo: 'MISIÓN · ESPERAN A DIRECCIÓN', items };
  }
  return {
    estado: FIJOS.direccion, linea2: conDesde(lista[0].titulo, lista[0].ts, c), completo: lista[0].titulo, desde: lista[0].hace, ts: null,
    titulo: `MISIÓN · ESPERAN A DIRECCIÓN · ${lista.length}`, items,
  };
}

/**
 * DIRECCIÓN (human checkpoint): «DECIDE n» o «AL DÍA».
 * @param {Contexto} c @returns {Nucleo}
 */
export function cajaDireccion(c) {
  const { lista, items } = pendientes(c);
  if (sinTitulos(c.items)) return { estado: SIN_DATO_ESTADO, linea2: SIN_TITULOS, completo: SIN_TITULOS, desde: null, ts: null, items };
  const n = lista.length;
  const texto = n === 0 ? 'nada espera su decisión' : `${n} ítem${n === 1 ? '' : 's'} esperan su decisión`;
  const estado = n === 0 ? FIJOS.bandejaNodoAlDia : celda(`DECIDE ${n}`, 'c-violeta');
  return { estado, linea2: texto, completo: texto, desde: null, ts: null, items };
}
