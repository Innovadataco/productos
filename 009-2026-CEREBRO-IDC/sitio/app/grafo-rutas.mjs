// @ts-check
/**
 * Rutas sobre las líneas fijas (FORMA §9b.3): la ruta más corta entre dos cajas, calculada de la tabla de
 * `grafo-tabla.mjs`. Desempate fijo, para que la misma ruta salga en cada lectura:
 *  - una integración (caja lateral punteada) nunca sirve de paso;
 *  - los tramos Fábrica → ODIN pesan 1,05 (105 centésimas): a igual largo, la ruta va por el Líder;
 *  - a igual peso, gana el tronco (Fábrica Inv) y luego el orden de la tabla.
 */
import { CAJAS, LINEAS, INTEGRACIONES } from './grafo-tabla.mjs';

/** Caja que gana un empate de peso: el tronco central del grafo. */
const TRONCO = 'fabrica_inv';

/**
 * @typedef {Readonly<{nodos: ReadonlyArray<string>, tramos: ReadonlyArray<Readonly<{id: string, sentido: 1 | -1}>>}>} Ruta
 */

/**
 * @param {ReadonlyArray<{id: string}>} cajas
 * @param {ReadonlyArray<{id: string, a: string, b: string, peso: number}>} lineas
 * @returns {Map<string, Array<{a: string, hacia: string, id: string, sentido: 1 | -1, peso: number}>>}
 */
function vecinos(cajas, lineas) {
  const mapa = new Map(cajas.map((c) => [c.id, []]));
  for (const l of lineas) {
    mapa.get(l.a)?.push({ a: l.a, hacia: l.b, id: l.id, sentido: 1, peso: l.peso });
    mapa.get(l.b)?.push({ a: l.b, hacia: l.a, id: l.id, sentido: -1, peso: l.peso });
  }
  return mapa;
}

/** La caja pendiente de menor distancia; a igual distancia, la primera del orden de desempate. */
function siguiente(pendientes, dist) {
  let mejor = null;
  for (const id of pendientes) if (mejor === null || /** @type {number} */ (dist.get(id)) < /** @type {number} */ (dist.get(mejor))) mejor = id;
  return mejor;
}

/**
 * Dijkstra desde `origen`: el tramo previo de cada caja alcanzada.
 * @param {string} origen
 * @param {ReadonlyArray<string>} orden ids en orden de desempate
 * @param {ReturnType<typeof vecinos>} salidas
 * @param {ReadonlySet<string>} integraciones
 */
function recorrer(origen, orden, salidas, integraciones) {
  const dist = new Map(orden.map((id) => [id, Infinity]));
  const previo = new Map();
  dist.set(origen, 0);
  const pendientes = new Set(orden);
  for (let u = siguiente(pendientes, dist); u !== null; u = siguiente(pendientes, dist)) {
    if (dist.get(u) === Infinity) break;
    pendientes.delete(u);
    if (integraciones.has(u) && u !== origen) continue;
    for (const t of salidas.get(u) ?? []) {
      const d = /** @type {number} */ (dist.get(u)) + t.peso;
      if (d < /** @type {number} */ (dist.get(t.hacia))) {
        dist.set(t.hacia, d);
        previo.set(t.hacia, t);
      }
    }
  }
  return previo;
}

/**
 * @param {string} origen
 * @param {string} destino
 * @param {Map<string, {a: string, id: string, sentido: 1 | -1}>} previo
 * @returns {Ruta | null}
 */
function reconstruir(origen, destino, previo) {
  const nodos = [destino];
  const tramos = [];
  for (let c = destino; c !== origen;) {
    const t = previo.get(c);
    if (t === undefined) return null;
    tramos.unshift(Object.freeze({ id: t.id, sentido: t.sentido }));
    nodos.unshift(t.a);
    c = t.a;
  }
  return Object.freeze({ nodos: Object.freeze(nodos), tramos: Object.freeze(tramos) });
}

/**
 * Calcula todas las rutas de una tabla y devuelve la consulta.
 * @param {ReadonlyArray<{id: string}>} cajas
 * @param {ReadonlyArray<{id: string, a: string, b: string, peso: number}>} lineas
 * @param {ReadonlyArray<string>} integraciones
 * @returns {{ruta: (a: string, b: string) => Ruta}}
 */
export function crearRutas(cajas, lineas, integraciones) {
  const ids = cajas.map((c) => c.id);
  const orden = [...ids.filter((id) => id === TRONCO), ...ids.filter((id) => id !== TRONCO)];
  const salidas = vecinos(cajas, lineas);
  const fijas = new Set(integraciones);
  /** @type {Map<string, Map<string, Ruta | null>>} */
  const tabla = new Map();
  for (const a of ids) {
    const previo = recorrer(a, orden, salidas, fijas);
    tabla.set(a, new Map(ids.map((b) => [b, a === b ? Object.freeze({ nodos: Object.freeze([a]), tramos: Object.freeze([]) }) : reconstruir(a, b, previo)])));
  }
  return {
    ruta(a, b) {
      const fila = typeof a === 'string' ? tabla.get(a) : undefined;
      if (fila === undefined || typeof b !== 'string' || !fila.has(b)) throw new Error('nodo desconocido');
      const r = fila.get(b);
      if (r === null || r === undefined) throw new Error('sin ruta');
      return r;
    },
  };
}

const RUTAS = crearRutas(CAJAS, LINEAS, INTEGRACIONES);

/**
 * La ruta más corta de `a` a `b` sobre las líneas fijas.
 * @param {string} a
 * @param {string} b
 * @returns {Ruta}
 * @throws {Error} si un nodo no existe o no hay ruta
 */
export const ruta = (a, b) => RUTAS.ruta(a, b);
