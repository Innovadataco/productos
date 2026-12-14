// @ts-check
/**
 * Modelo del grafo (lo que `vista.mjs` entrega y `grafo-pintar.mjs` pinta): las 19 cajas con su contenido, su
 * encendido y su panel, y las líneas encendidas. Puro: no toca el DOM.
 */
import { CAJAS, CAJA_POR_ID } from './grafo-tabla.mjs';
import { armarFlujo, encender, VENTANA_MS } from './grafo-eventos.mjs';
import { itemsDe } from './grafo-bandeja.mjs';
import { flujoDecide } from './grafo-decide.mjs';
import { conEdadAlInicio } from './grafo-texto.mjs';
import {
  cajaRol, cajaTarea, cajaCeo, cajaIntegracion, cajaBandeja, cajaGithub, cajaProduccion, cajaMision, cajaDireccion,
} from './grafo-cajas.mjs';
import { panelCaja, panelLinea } from './grafo-panel.mjs';

const TAREAS = new Set(['auditoria', 'parte_diario']);
const INTEGRACIONES = new Set(['google_mcp', 'vps', 'cloudflare', 'telegram']);
const ESPECIALES = new Map([
  ['ceo_idc', cajaCeo], ['bandeja', cajaBandeja], ['github', cajaGithub], ['produccion', cajaProduccion],
  ['mision', cajaMision], ['direccion', cajaDireccion],
]);

/** El contenido de una caja, según de qué clase es. @param {string} id @param {import('./grafo-cajas.mjs').Contexto} c */
function nucleoDe(id, c) {
  const especial = ESPECIALES.get(id);
  if (especial !== undefined) return especial(c);
  if (TAREAS.has(id)) return cajaTarea(id, c);
  return INTEGRACIONES.has(id) ? cajaIntegracion(id, c) : cajaRol(id, c);
}

/** @param {string} etiqueta @param {string} estado @param {string} linea2 @param {boolean} activa @param {boolean} [deducido] */
const ariaDe = (etiqueta, estado, linea2, activa, deducido) => {
  const dicho = linea2.replace(/\.$/, '');
  const estadoDicho = deducido === true ? `${estado.replace(/~$/, '')}, rol deducido` : estado;
  return `${etiqueta}. Estado: ${estadoDicho}. ${dicho}${activa ? '. Con actividad en los últimos 5 minutos' : ''}. Abrir detalle.`;
};

/**
 * @param {string} id
 * @param {import('./grafo-cajas.mjs').Contexto} c
 * @param {ReturnType<typeof encender>} enc
 * @param {boolean} apagado
 */
function armarCaja(id, c, enc, apagado) {
  const base = /** @type {any} */ (CAJA_POR_ID.get(id));
  const n = nucleoDe(id, c);
  const reciente = n.ts !== null && c.ahoraMs - n.ts < VENTANA_MS;
  const activa = !apagado && (enc.cajas.has(id) || reciente);
  const caja = {
    id, titulo: n.titulo ?? base.nombre, estado: n.estado, linea2: n.linea2, corta: conEdadAlInicio(n.linea2), completo: n.completo, desde: n.desde, activa,
    aria: ariaDe(base.etiqueta, n.estado.texto, n.linea2, activa, n.deducido),
  };
  return { ...caja, panel: panelCaja(caja, n, c, activa) };
}

/**
 * @param {{foto: Record<string, any>, ahoraMs: number, generadaMs: number, apagado?: boolean}} d
 * @returns {{cajas: Array<ReturnType<typeof armarCaja>>, lineas: Array<ReturnType<typeof panelLinea>>, flujo: ReturnType<typeof armarFlujo>, decide: ReturnType<typeof flujoDecide>}}
 */
export function armarGrafo({ foto, ahoraMs, generadaMs, apagado = false }) {
  const flujo = armarFlujo(foto.eventos, generadaMs);
  const items = itemsDe(foto.bandeja, generadaMs, ahoraMs);
  const enc = apagado ? { lineas: new Map(), cajas: new Map() } : encender(flujo, ahoraMs);
  const c = { foto, generadaMs, ahoraMs, flujo, items };
  return {
    cajas: CAJAS.map((b) => armarCaja(b.id, c, enc, apagado)),
    lineas: [...enc.lineas].map(([id, l]) => panelLinea(id, l)),
    flujo,
    decide: flujoDecide(items, generadaMs),
  };
}

/**
 * Ids de las cajas que no tienen su línea 2 real (vacía, solo espacios o ausente): un defecto.
 * @param {ReadonlyArray<{id: string, linea2?: string}>} cajas
 * @returns {string[]}
 */
export function cajasSinLinea2(cajas) {
  const con = new Map(cajas.map((c) => [c.id, c]));
  return CAJAS.map((c) => c.id).filter((id) => (con.get(id)?.linea2 ?? '').trim() === '');
}
