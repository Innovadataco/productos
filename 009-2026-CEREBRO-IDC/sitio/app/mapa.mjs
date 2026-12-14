// @ts-check
/**
 * Geometría del mapa del flujo (FORMA §4): única fuente de las posiciones de los 12 nodos
 * y de las 11 líneas fijas. Todo es inmutable y se consulta con `Map.get`.
 */
import { tablaCongelada } from './textos.mjs';

/** Lienzo de 1090 × 528 px con cuadrícula de 28 px. */
export const LIENZO = Object.freeze({ ancho: 1090, alto: 528, cuadricula: 28 });
/** Tamaño de cada nodo. */
export const NODO = Object.freeze({ ancho: 168, alto: 64 });

const COLUMNAS = Object.freeze([26, 246, 466, 686, 906]);
const FILAS = Object.freeze([28, 168, 308, 448]);

/** [nodo, columna, fila] según la tabla de FORMA §4. */
const CELDAS = Object.freeze([
  ['direccion', 1, 1],
  ['ceo_idc', 1, 2], ['bandeja', 2, 2], ['lider', 3, 2], ['fabrica_pi', 4, 2], ['desarrollo_pi', 5, 2],
  ['github', 2, 3], ['fabrica_inv', 4, 3], ['desarrollo_inv', 5, 3],
  ['produccion', 2, 4], ['fabrica_cerebro', 4, 4], ['desarrollo_cerebro', 5, 4],
]);

/** Nodos por id, con su esquina superior izquierda y su tamaño. */
export const NODOS = tablaCongelada(CELDAS.map(([id, col, fila]) => /** @type {const} */ ([
  String(id),
  Object.freeze({
    id: String(id), x: COLUMNAS[Number(col) - 1], y: FILAS[Number(fila) - 1], ancho: NODO.ancho, alto: NODO.alto,
  }),
])));

const MEDIO_ANCHO = NODO.ancho / 2;
const MEDIO_ALTO = NODO.alto / 2;

/** @param {string} id @returns {{x: number, y: number}} */
function nodo(id) {
  return /** @type {any} */ (NODOS.get(id));
}

/** Punto en el borde derecho (der), izquierdo (izq), inferior (aba) o superior (arr) de un nodo. */
const borde = Object.freeze({
  /** @param {string} id */ der: (id) => [nodo(id).x + NODO.ancho, nodo(id).y + MEDIO_ALTO],
  /** @param {string} id */ izq: (id) => [nodo(id).x, nodo(id).y + MEDIO_ALTO],
  /** @param {string} id */ aba: (id) => [nodo(id).x + MEDIO_ANCHO, nodo(id).y + NODO.alto],
  /** @param {string} id */ arr: (id) => [nodo(id).x + MEDIO_ANCHO, nodo(id).y],
});

/**
 * Línea de un nodo al siguiente en la misma fila (horizontal).
 * @param {string} a @param {string} b
 */
const horizontal = (a, b) => [borde.der(a), borde.izq(b)];
/**
 * Línea de un nodo al de abajo en la misma columna (vertical).
 * @param {string} a @param {string} b
 */
const vertical = (a, b) => [borde.aba(a), borde.arr(b)];
/**
 * Bajada del Líder: por el centro de su columna hasta la fila de la fábrica y luego a su borde izquierdo.
 * @param {string} fabrica
 */
const bajada = (fabrica) => {
  const [x0, y0] = borde.aba('lider');
  const [x1, y1] = borde.izq(fabrica);
  return [[x0, y0], [x0, y1], [x1, y1]];
};

/** @type {ReadonlyArray<readonly [string, string, number[][]]>} */
const DEFINICION = [
  ['direccion', 'ceo_idc', vertical('direccion', 'ceo_idc')],
  ['ceo_idc', 'bandeja', horizontal('ceo_idc', 'bandeja')],
  ['bandeja', 'lider', horizontal('bandeja', 'lider')],
  ['lider', 'fabrica_pi', horizontal('lider', 'fabrica_pi')],
  ['fabrica_pi', 'desarrollo_pi', horizontal('fabrica_pi', 'desarrollo_pi')],
  ['lider', 'fabrica_inv', bajada('fabrica_inv')],
  ['lider', 'fabrica_cerebro', bajada('fabrica_cerebro')],
  ['fabrica_inv', 'desarrollo_inv', horizontal('fabrica_inv', 'desarrollo_inv')],
  ['fabrica_cerebro', 'desarrollo_cerebro', horizontal('fabrica_cerebro', 'desarrollo_cerebro')],
  ['bandeja', 'github', vertical('bandeja', 'github')],
  ['github', 'produccion', vertical('github', 'produccion')],
];

/** @param {number[][]} puntos */
const congelarPuntos = (puntos) => Object.freeze(puntos.map((p) => Object.freeze([...p])));

/** Las 11 líneas fijas, de su primer nodo al segundo. */
export const LINEAS = Object.freeze(DEFINICION.map(([a, b, puntos]) => Object.freeze({
  id: `${a}-${b}`,
  entre: Object.freeze([a, b]),
  puntos: congelarPuntos(puntos),
})));

/** Línea por pareja, en cualquiera de los dos sentidos. */
const POR_PAREJA = tablaCongelada(LINEAS.flatMap((l) => [
  /** @type {const} */ ([`${l.entre[0]}|${l.entre[1]}`, l]),
  /** @type {const} */ ([`${l.entre[1]}|${l.entre[0]}`, l]),
]));

/** @param {string} id */
const centro = (id) => [nodo(id).x + MEDIO_ANCHO, nodo(id).y + MEDIO_ALTO];

/**
 * Ruta del punto que viaja de `de` a `para`: la línea fija si existe (en el sentido del evento),
 * si no, la recta entre los centros. Sin `de` o con nodos desconocidos no hay ruta.
 * @param {unknown} de
 * @param {unknown} para
 * @returns {Readonly<{ok: true, linea: string | null, puntos: ReadonlyArray<ReadonlyArray<number>>}> | Readonly<{ok: false}>}
 */
export function ruta(de, para) {
  const conocidos = typeof de === 'string' && typeof para === 'string' && de !== para
    && NODOS.has(de) && NODOS.has(para);
  if (!conocidos) return Object.freeze({ ok: false });
  const linea = POR_PAREJA.get(`${de}|${para}`);
  if (linea === undefined) {
    return Object.freeze({ ok: true, linea: null, puntos: congelarPuntos([centro(de), centro(para)]) });
  }
  const alReves = linea.entre[0] !== de;
  const puntos = alReves ? [...linea.puntos].reverse() : [...linea.puntos];
  return Object.freeze({ ok: true, linea: linea.id, puntos: congelarPuntos(puntos.map((p) => [...p])) });
}
