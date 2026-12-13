/**
 * El salto de precio (tick) por rango, INFERIDO DE LA HISTORIA: no hay fuente oficial verificada. Se infirió con los cierres
 * enteros desde 2025-01-01 y se cumple al 100 % (`scripts/verificar-tick.ts` lo vuelve a medir). Antes de 2025 el patrón era
 * otro: la tabla vale DESDE esa fecha. Puro y exacto (Decimal): sin reloj, base ni red.
 *
 * - precio < 5.000: paso de 5 · de 5.000 a < 10.000: paso de 10 · de 10.000 en adelante: paso de 20.
 * - NO verificado: los bordes exactos y los precios de más de 100.000. En esos casos se usa el paso MAYOR de los dos vecinos
 *   (conservador) y el resultado dice `enBorde: true` para que la pantalla lo rotule. No es un dato del mercado.
 * - Los precios de la rejilla son los múltiplos del paso de su rango; como 5 | 10 | 20, las rejillas encajan en los bordes.
 */
import { Prisma } from "@prisma/client";

type Decimal = Prisma.Decimal;
const D = (v: string | number): Decimal => new Prisma.Decimal(v);

export interface FilaTick {
  readonly desde: Decimal;
  /** Exclusivo, salvo en la última fila (inclusivo): sobre ese tope el precio ya no está verificado. */
  readonly hasta: Decimal;
  readonly paso: Decimal;
}

export const TABLA_TICK_INFERIDA: readonly FilaTick[] = Object.freeze([
  Object.freeze({ desde: D(0), hasta: D(5000), paso: D(5) }),
  Object.freeze({ desde: D(5000), hasta: D(10000), paso: D(10) }),
  Object.freeze({ desde: D(10000), hasta: D(100000), paso: D(20) }),
]);

export const TICK_INFERIDO = Object.freeze({
  vigenteDesde: "2025-01-01",
  fuente: "INFERIDA_DE_LA_HISTORIA",
  rotulo: "inferida de la historia (2025-2026), sin fuente oficial",
} as const);

export interface PasoDelPrecio {
  readonly paso: Decimal;
  /** El precio está en un borde (5.000 o 10.000) o sobre lo verificado (> 100.000): el paso es el mayor de los vecinos. */
  readonly enBorde: boolean;
}
export interface RotuloTick {
  readonly fuente: typeof TICK_INFERIDO.fuente;
  readonly rotulo: string;
  readonly enBorde: boolean;
}

const ULTIMA = TABLA_TICK_INFERIDA.length - 1;
const CERO = D(0);

function validar(precio: unknown): asserts precio is Decimal {
  if (!(precio instanceof Prisma.Decimal) || !precio.isFinite() || !precio.gt(0)) throw new RangeError("TICK_PRECIO_INVALIDO");
}

/** La fila que manda sobre el precio: desde ≤ precio < hasta; sobre el tope, la última. */
const filaDe = (p: Decimal): FilaTick => TABLA_TICK_INFERIDA.find((f, i) => i === ULTIMA || p.lt(f.hasta)) as FilaTick;
/** La fila del tramo que queda justo por DEBAJO de `p`: desde < p ≤ hasta (en un borde, la de abajo). */
const filaDebajoDe = (p: Decimal): FilaTick => TABLA_TICK_INFERIDA.find((f, i) => i === ULTIMA || p.lte(f.hasta)) as FilaTick;

export function pasoDe(precio: Decimal): PasoDelPrecio {
  validar(precio);
  const enBorde = TABLA_TICK_INFERIDA.slice(0, ULTIMA).some((f) => precio.eq(f.hasta)) || precio.gt(TABLA_TICK_INFERIDA[ULTIMA]!.hasta);
  return { paso: filaDe(precio).paso, enBorde };
}

/** El menor tick ≥ precio (si ya está en el tick, el mismo). */
export function alSiguienteTick(precio: Decimal): Decimal {
  validar(precio);
  const { paso } = filaDe(precio);
  return precio.div(paso).ceil().mul(paso);
}

/** El mayor tick ≤ precio (si ya está en el tick, el mismo). Bajo el primer tick da 0, que no es un precio. */
export function alTickAnterior(precio: Decimal): Decimal {
  validar(precio);
  const { paso } = filaDe(precio);
  return precio.div(paso).floor().mul(paso);
}

/** El primer tick ESTRICTAMENTE por encima de `precio` (de 0, el primero de la tabla). */
export function unTickMas(precio: Decimal): Decimal {
  if (precio instanceof Prisma.Decimal && precio.isZero()) return TABLA_TICK_INFERIDA[0]!.paso;
  const arriba = alSiguienteTick(precio);
  return arriba.gt(precio) ? arriba : arriba.add(filaDe(arriba).paso);
}

/** El primer tick ESTRICTAMENTE por debajo de `precio`; 0 si no hay (no es un precio). */
export function unTickMenos(precio: Decimal): Decimal {
  const abajo = alTickAnterior(precio);
  if (abajo.lt(precio)) return abajo;
  return Prisma.Decimal.max(CERO, abajo.sub(filaDebajoDe(abajo).paso));
}

/** El tick más cercano; en empate, el de arriba. Nunca 0: bajo el primer tick, el primer tick. */
export function alTickMasCercano(precio: Decimal): Decimal {
  const arriba = alSiguienteTick(precio);
  const abajo = alTickAnterior(precio);
  if (abajo.lte(0)) return arriba;
  return precio.sub(abajo).lt(arriba.sub(precio)) ? abajo : arriba;
}

/** El rótulo del tick que usó un cálculo: `enBorde` si ALGUNO de los precios que tocó cae en un borde. */
export function tickDe(precios: readonly Decimal[]): RotuloTick {
  return {
    fuente: TICK_INFERIDO.fuente,
    rotulo: TICK_INFERIDO.rotulo,
    enBorde: precios.some((p) => pasoDe(p).enBorde),
  };
}
