// @ts-check
/**
 * Animación de los mensajes nuevos (FORMA §9b.7): un punto por mensaje que recorre su ruta UNA vez, tramo a
 * tramo y en cadena, con `getPointAtLength` (como `travel()` del boceto). Con movimiento reducido no hay punto.
 * El plan y la posición son puros; el reloj (`raf`) y las líneas (`camino`) entran por parámetro.
 */
import { claseAdmitida } from './dom.mjs';

const NAMESPACE_SVG = 'http://www.w3.org/2000/svg';
/** Duración mínima de un tramo, y milisegundos por unidad de largo del trazo. */
export const DURACION_MIN_MS = 420;
export const MS_POR_UNIDAD = 10;
/** Espera entre el arranque de un mensaje y el siguiente del mismo lote. */
export const ESCALON_MS = 700;
const RADIO_PUNTO = 4;

/** @typedef {Readonly<{id: string, sentido: 1 | -1, L: number, dur: number}>} Tramo */

/**
 * @param {import('./grafo-eventos.mjs').FlujoEvento} ev
 * @param {(id: string) => {getTotalLength: () => number} | null} camino
 * @returns {Tramo[]}
 */
export function planear(ev, camino) {
  return (ev.ruta?.tramos ?? []).map((t) => {
    const L = camino(t.id)?.getTotalLength() ?? 0;
    return { id: t.id, sentido: t.sentido, L, dur: Math.max(DURACION_MIN_MS, L * MS_POR_UNIDAD) };
  });
}

/**
 * Dónde va el punto a los `ms` de su arranque: el tramo y la fracción (0 a 1) de ese tramo; null si no ha
 * empezado o ya terminó.
 * @param {ReadonlyArray<Tramo>} plan
 * @param {number} ms
 * @returns {{i: number, k: number} | null}
 */
export function puntoEn(plan, ms) {
  if (ms < 0) return null;
  let resto = ms;
  for (const [i, t] of plan.entries()) {
    if (resto < t.dur) return { i, k: resto / t.dur };
    resto -= t.dur;
  }
  return null;
}

/** Aceleración y frenado suaves, como el boceto. @param {number} k */
const suave = (k) => (k < 0.5 ? 2 * k * k : 1 - ((-2 * k + 2) ** 2) / 2);

/**
 * @param {any} doc
 * @param {{appendChild: (hijo: any) => any}} svg
 * @param {string} color
 */
function crearPunto(doc, svg, color) {
  const punto = doc.createElementNS(NAMESPACE_SVG, 'circle');
  punto.classList.add(claseAdmitida('punto-msg'));
  if (color !== '') punto.classList.add(claseAdmitida(color));
  punto.setAttribute('r', String(RADIO_PUNTO));
  punto.setAttribute('aria-hidden', 'true');
  punto.setAttribute('visibility', 'hidden');
  svg.appendChild(punto);
  return punto;
}

/** Mueve el punto a su posición en `ms`; devuelve false si ya terminó. */
function mover(m, ms, camino) {
  const donde = puntoEn(m.plan, ms - m.inicio);
  if (donde === null) {
    if (ms >= m.inicio) m.punto.remove();
    return ms < m.inicio;
  }
  const t = m.plan[donde.i];
  const k = suave(donde.k);
  const q = /** @type {any} */ (camino(t.id)).getPointAtLength(t.sentido > 0 ? t.L * k : t.L * (1 - k));
  m.punto.setAttribute('cx', String(q.x));
  m.punto.setAttribute('cy', String(q.y));
  m.punto.setAttribute('visibility', 'visible');
  return true;
}

/**
 * Anima el lote: un punto por mensaje, escalonados. Devuelve cuántos puntos creó (0 con movimiento reducido,
 * sin `requestAnimationFrame` o sin nada que recorrer).
 * @param {{
 *   doc: any, svg: {appendChild: (hijo: any) => any}, lote: ReadonlyArray<import('./grafo-eventos.mjs').FlujoEvento>,
 *   camino: (id: string) => any, reducir: boolean, raf: ((f: (t: number) => void) => void) | undefined,
 * }} d
 * @returns {number}
 */
export function animarLote({ doc, svg, lote, camino, reducir, raf, }) {
  if (reducir || raf === undefined || lote.length === 0) return 0;
  const vivos = lote.map((ev, i) => ({ plan: planear(ev, camino), inicio: i * ESCALON_MS, color: ev.color }))
    .filter((m) => m.plan.length > 0)
    .map((m) => ({ ...m, punto: crearPunto(doc, svg, m.color) }));
  let t0 = null;
  let activos = vivos;
  const fotograma = (/** @type {number} */ t) => {
    t0 ??= t;
    activos = activos.filter((m) => mover(m, t - t0, camino));
    if (activos.length > 0) raf(fotograma);
  };
  if (vivos.length > 0) raf(fotograma);
  return vivos.length;
}
