// @ts-check
/**
 * Paneles del grafo (FORMA §6.1 y §9b.3): el contenido de lo que se abre al tocar una caja o una línea
 * encendida. Solo datos (texto plano): el DOM lo arma `panel.mjs` con `textContent`.
 */
import { CAJA_POR_ID } from './grafo-tabla.mjs';

const MAX_MENSAJES = 5;
const MUCHAS = 'con actividad en los últimos 5 minutos';
const POCAS = 'sin actividad en los últimos 5 minutos';

/** @param {string | null} id */
const nombre = (id) => (id !== null && CAJA_POR_ID.has(id) ? /** @type {any} */ (CAJA_POR_ID.get(id)).etiqueta : '');

/**
 * Una línea de «últimos mensajes» de una caja: hora, sentido y primera línea.
 * @param {string} id
 * @param {import('./grafo-eventos.mjs').FlujoEvento} e
 */
function lineaMensaje(id, e) {
  if (e.de === id && e.para !== null) return `${e.hora} → ${nombre(e.para)} · ${e.primera}`;
  if (e.para === id && e.de !== null) return `${e.hora} ← ${nombre(e.de)} · ${e.primera}`;
  return `${e.hora} · ${e.primera}`;
}

/**
 * Cuántas llamadas recibió una integración y de quién fueron más.
 * @param {string} id
 * @param {ReadonlyArray<import('./grafo-eventos.mjs').FlujoEvento>} flujo
 * @returns {string | null}
 */
function quienLaUsa(id, flujo) {
  const cuenta = new Map();
  for (const e of flujo) if (e.tipo === 'INTEGRACION' && e.para === id && e.de !== null) cuenta.set(e.de, (cuenta.get(e.de) ?? 0) + 1);
  const [mas] = [...cuenta].sort((a, b) => b[1] - a[1]);
  return mas === undefined ? null : `${nombre(mas[0])} (${mas[1]} ${mas[1] === 1 ? 'llamada' : 'llamadas'})`;
}

/**
 * @param {{id: string, estado: {texto: string}, completo: string, desde: string | null}} caja
 * @param {{titulo?: string, items?: ReadonlyArray<object>, filas?: ReadonlyArray<readonly [string, string]>}} nucleo
 * @param {{flujo: ReadonlyArray<import('./grafo-eventos.mjs').FlujoEvento>}} contexto
 * @param {boolean} activa
 */
export function panelCaja(caja, nucleo, contexto, activa) {
  const base = /** @type {any} */ (CAJA_POR_ID.get(caja.id));
  const usa = quienLaUsa(caja.id, contexto.flujo);
  const filas = [
    ['Estado', caja.estado.texto.replace(/~$/, '')], ['Ahora', caja.completo], ['Desde', caja.desde === null ? 'sin dato' : `hace ${caja.desde}`],
    ['Actividad', activa ? MUCHAS : POCAS],
    ...(nucleo.filas ?? []), ...(usa === null ? [] : [['La usa más', usa]]),
  ];
  const mensajes = contexto.flujo.filter((e) => e.de === caja.id || e.para === caja.id).slice(0, MAX_MENSAJES).map((e) => lineaMensaje(caja.id, e));
  const titulo = caja.id === 'mision' ? (nucleo.titulo ?? '').replace('MISIÓN · ', '') : base.etiqueta.toUpperCase();
  return { titulo, filas, mensajes, items: nucleo.items ?? [] };
}

/**
 * Cómo viajó un mensaje: línea directa o recorrido por el grafo.
 * @param {import('./grafo-eventos.mjs').FlujoEvento} e
 */
function viaDe(e) {
  const r = e.ruta;
  if (r === null) return '';
  const tramos = r.tramos.length;
  const camino = r.nodos.map(nombre).join(' → ');
  return `${tramos === 1 ? 'Línea directa' : 'Recorrido'}: ${camino} · ${tramos} ${tramos === 1 ? 'tramo' : 'tramos'}`;
}

/**
 * Una línea encendida: su aria y su panel (el mensaje más nuevo y hasta 5 que pasan por ella).
 * @param {string} id
 * @param {{nivel: 'l1' | 'l2' | 'l3', eventos: ReadonlyArray<import('./grafo-eventos.mjs').FlujoEvento>}} linea
 */
export function panelLinea(id, linea) {
  const nuevo = linea.eventos[0];
  return {
    id, nivel: linea.nivel,
    aria: `Línea encendida: ${nombre(nuevo.de)} → ${nombre(nuevo.para)}, ${nuevo.hora}. Abrir mensaje.`,
    panel: {
      titulo: nuevo.titulo,
      eventos: linea.eventos.slice(0, MAX_MENSAJES).map((e) => ({ titulo: e.titulo, completo: e.completo, via: viaDe(e) })),
    },
  };
}
