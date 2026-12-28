// @ts-check
/**
 * Del feed de eventos al flujo del grafo (FORMA §9b.3 y §9b.4): qué eventos son aristas (origen y destino
 * resueltos), por qué ruta van, qué líneas y cajas están encendidas (5 min) y cuáles son nuevos en una lectura.
 * Todo puro: el reloj entra por parámetro y nada toca el DOM.
 */
import { CAJA_POR_ID } from './grafo-tabla.mjs';
import { ruta } from './grafo-rutas.mjs';
import { TEXTOS_FIJOS, NOMBRE_PRODUCTO } from './textos.mjs';

/** Cuánto dura encendido un mensaje: 5 minutos. */
export const VENTANA_MS = 5 * 60 * 1000;
/** Tope de mensajes que se animan de una lectura (los más nuevos). */
export const MAX_LOTE = 6;
const MS_MINUTO = 60 * 1000;
const MIN_DIA = 24 * 60;
const DESFASE_BOGOTA_MIN = 5 * 60;
const NIVEL_1_MS = 90 * 1000;
const NIVEL_2_MS = 180 * 1000;
/** Tipos de evento que son aristas cuando traen origen y destino resueltos. */
const TIPOS_ARISTA = new Set(['SESION_MSG', 'MENSAJE', 'CIERRE', 'COMMIT', 'INTEGRACION', 'ODIN_SYNC']);
const CAJAS_DIRECCION = new Set(['mision', 'direccion']);
const CAJAS_LATERALES = new Set(['auditoria', 'parte_diario', 'google_mcp', 'telegram', 'cloudflare', 'vps']);

/**
 * @typedef {Readonly<{
 *   clave: string, ts: number, hora: string, tipo: string, de: string | null, para: string | null,
 *   texto: string | null, primera: string, completo: string, titulo: string, color: '' | 'int' | 'dec',
 *   ruta: import('./grafo-rutas.mjs').Ruta | null, repo: string | null,
 * }>} FlujoEvento
 */

/** Minuto del día (hora de Bogotá) de un instante. @param {number} ms */
const minutoDelDia = (ms) => ((Math.floor(ms / MS_MINUTO) - DESFASE_BOGOTA_MIN) % MIN_DIA + MIN_DIA) % MIN_DIA;

/**
 * El instante de una hora `HH:MM` del feed: la de hoy respecto a la foto, o la de ayer si es posterior a ella.
 * @param {string} hora
 * @param {number} generadaMs
 * @returns {number}
 */
export function tsDeHora(hora, generadaMs) {
  const [h, m] = hora.split(':').map(Number);
  let diferencia = h * 60 + m - minutoDelDia(generadaMs);
  if (diferencia > 0) diferencia -= MIN_DIA;
  return generadaMs + diferencia * MS_MINUTO;
}

/**
 * La primera línea no vacía de un texto.
 * @param {string | null} texto
 * @returns {string}
 */
export function primeraLinea(texto) {
  if (typeof texto !== 'string') return '';
  return texto.split('\n').map((l) => l.trim()).find((l) => l !== '') ?? '';
}

/** @param {string | null} id @param {string | null} [nombre] */
export const nombreCaja = (id, nombre = null) => (id !== null && CAJA_POR_ID.has(id)
  ? /** @type {any} */ (CAJA_POR_ID.get(id)).etiqueta
  : (typeof nombre === 'string' && nombre !== '' ? nombre : TEXTOS_FIJOS.sesionDesconocida));

/** «De → Para» de un evento del flujo, sin hora ni texto (lo que anuncia la región viva). @param {FlujoEvento} ev */
export const deParaDe = (ev) => `${nombreCaja(ev.de)} → ${nombreCaja(ev.para)}`;

/** Frase cerrada de un evento sin texto: lo único que se dice de él (el texto de sesión no viaja). @param {Record<string, any>} ev */
function fraseCerrada(ev) {
  switch (ev.tipo) {
    case 'MENSAJE': return 'mensaje nuevo en la BANDEJA';
    case 'CIERRE': return 'se cierra un mensaje';
    case 'COMMIT': return ev.cantidad === 1 ? '1 commit nuevo' : `${ev.cantidad} commits nuevos`;
    case 'SESION': return 'actividad de la sesión';
    case 'INTEGRACION': return typeof ev.herramienta === 'string' ? ev.herramienta : 'llamada';
    case 'DESPLIEGUE': return String(ev.texto);
    default: return String(ev.tipo);
  }
}

/**
 * Primera línea y texto completo de un evento.
 * @param {Record<string, any>} ev
 * @returns {{primera: string, completo: string}}
 */
function textosDe(ev) {
  switch (ev.tipo) {
    case 'ODIN_SYNC': return { primera: TEXTOS_FIJOS.odinSync, completo: TEXTOS_FIJOS.odinSync };
    case 'SESION_MSG': return { primera: TEXTOS_FIJOS.mensajeSesion, completo: TEXTOS_FIJOS.mensajeSesion };
    case 'CAIDA': case 'RECUPERA': {
      const producto = NOMBRE_PRODUCTO.get(ev.producto) ?? '';
      const dicho = `${producto} · ${ev.tipo === 'CAIDA' ? 'no responde' : 'responde de nuevo'}`;
      return { primera: dicho, completo: dicho };
    }
    default: {
      const dicho = fraseCerrada(ev);
      return { primera: dicho, completo: dicho };
    }
  }
}

/** @param {string | null} de @param {string | null} para @param {string} tipo @returns {'' | 'int' | 'dec'} */
function colorDe(de, para, tipo) {
  if (para !== null && CAJAS_DIRECCION.has(para)) return 'dec';
  if (tipo === 'INTEGRACION' || (para !== null && CAJAS_LATERALES.has(para)) || (de !== null && CAJAS_LATERALES.has(de))) return 'int';
  return '';
}

/** Un DESPLIEGUE no trae origen ni destino: recorre GitHub · CI → Dirección → Producción (FORMA §9b.6c). */
const EXTREMOS_DESPLIEGUE = Object.freeze({ de: 'github', para: 'produccion' });

/** La ruta del evento, o null si no es una arista con origen y destino conocidos. */
function rutaDe(ev) {
  if (ev.tipo === 'DESPLIEGUE') return ruta(EXTREMOS_DESPLIEGUE.de, EXTREMOS_DESPLIEGUE.para);
  const conocidos = TIPOS_ARISTA.has(ev.tipo) && CAJA_POR_ID.has(ev.de) && CAJA_POR_ID.has(ev.para);
  return conocidos ? ruta(ev.de, ev.para) : null;
}

/**
 * @param {Record<string, any>} ev evento ya validado de la foto
 * @param {number} generadaMs
 * @returns {FlujoEvento}
 */
function armarEvento(ev, generadaMs) {
  const { primera, completo } = textosDe(ev);
  const { de, para } = ev.tipo === 'DESPLIEGUE' ? EXTREMOS_DESPLIEGUE : ev;
  const titulo = de !== null && para !== null
    ? `${nombreCaja(de)} → ${nombreCaja(para, ev.para_nombre)} · ${ev.hora} · ${primera}`
    : `${ev.hora} · ${primera}`;
  return Object.freeze({
    clave: [ev.hora, ev.tipo, ev.de, ev.para, ev.texto, ev.detalle, ev.herramienta, ev.objetivo].join('|'),
    ts: tsDeHora(ev.hora, generadaMs), hora: ev.hora, tipo: ev.tipo, de, para, texto: ev.texto, repo: ev.repo,
    primera, completo, titulo, color: colorDe(de, para, ev.tipo), ruta: rutaDe(ev),
  });
}

/**
 * Los eventos de la foto (la más nueva primero) como flujo del grafo.
 * @param {ReadonlyArray<Record<string, any>>} eventos
 * @param {number} generadaMs
 * @returns {ReadonlyArray<FlujoEvento>}
 */
export function armarFlujo(eventos, generadaMs) {
  return Object.freeze(eventos.map((ev) => armarEvento(ev, generadaMs)));
}

/** @param {number} edad @returns {'l1' | 'l2' | 'l3'} */
const nivelDe = (edad) => (edad < NIVEL_1_MS ? 'l1' : edad < NIVEL_2_MS ? 'l2' : 'l3');

/**
 * Líneas y cajas encendidas a `ahoraMs`: un tramo compartido por varias rutas es UNA entrada, con el nivel del
 * evento más reciente. `eventos` de cada línea son todos los que pasan por ella, del más nuevo al más viejo.
 * @param {ReadonlyArray<FlujoEvento>} flujo
 * @param {number} ahoraMs
 * @returns {{lineas: Map<string, {nivel: 'l1' | 'l2' | 'l3', eventos: FlujoEvento[]}>, cajas: Map<string, 'l1' | 'l2' | 'l3'>}}
 */
export function encender(flujo, ahoraMs) {
  const orden = [...flujo].sort((a, b) => b.ts - a.ts);
  const lineas = new Map();
  const cajas = new Map();
  const historia = new Map();
  for (const ev of orden) {
    const edad = Math.max(0, ahoraMs - ev.ts);
    for (const id of [ev.de, ev.para]) if (id !== null && CAJA_POR_ID.has(id) && edad < VENTANA_MS && !cajas.has(id)) cajas.set(id, nivelDe(edad));
    for (const t of ev.ruta?.tramos ?? []) {
      if (!historia.has(t.id)) historia.set(t.id, []);
      historia.get(t.id).push(ev);
      if (edad < VENTANA_MS && !lineas.has(t.id)) lineas.set(t.id, { nivel: nivelDe(edad), eventos: historia.get(t.id) });
    }
  }
  return { lineas, cajas };
}

/**
 * Los eventos nuevos de una lectura respecto a lo ya visto. La primera lectura (`vistos` nulo) no anima nada:
 * recargar no reanima lo ya visto. Solo se animan los que tienen algo que recorrer, del más viejo al más nuevo.
 * @param {ReadonlyMap<string, number> | null} vistos cuántas veces se vio cada clave
 * @param {ReadonlyArray<FlujoEvento>} flujo
 * @returns {{nuevos: FlujoEvento[], vistos: Map<string, number>}}
 */
export function eventosNuevos(vistos, flujo) {
  const ahora = new Map();
  const nuevos = [];
  for (const ev of [...flujo].reverse()) {
    const n = (ahora.get(ev.clave) ?? 0) + 1;
    ahora.set(ev.clave, n);
    const esNuevo = vistos !== null && n > (vistos.get(ev.clave) ?? 0);
    if (esNuevo && (ev.ruta?.tramos.length ?? 0) > 0) nuevos.push(ev);
  }
  return { nuevos: nuevos.slice(-MAX_LOTE), vistos: ahora };
}
