/**
 * El costo de un lote, en sus DOS bases (única puerta a `costoTotal`; una prueba, tests/unit/lotes/costo-lote.test.ts, impide leerlo por su cuenta).
 * Verificado por fuente (FuenteCosto):
 *   - TRII_ORDEN: construir.ts escribe `costoTotal = orden.totalInvertido` (cantidad × costo unitario, el bruto SIN comisión) y
 *     `comision = orden.comision` aparte.
 *   - AV_PORTAL (lote de escisión, escision.ts): `costoTotal = costoUnitario × cantidad` y `comision = 0`: sumar la comisión no cambia nada,
 *     así que no se cuenta dos veces.
 * Las dos bases:
 *   - `costoDelLote` = costoTotal + comision: lo que COSTÓ el lote. Es el de las decisiones sobre una venta (el costo FIFO de la venta
 *     simulada: ganancia realizada, equilibrio de venta, probabilidad) .
 *   - `costoSinComisionDelLote` = costoTotal: la base del tablero y de la hoja (costo vivo, costo base de las asignaciones, evolución),
 *     donde las comisiones se restan APARTE (src/tablero/calculo.ts: «ganancia total = … − comisiones»); sumarlas al costo las restaría dos veces.
 * Quién usa cuál: el SIMULADOR (el costo FIFO de una venta simulada, vía `costoAbiertoDelLote` en lotes-abiertos.ts, y el costo promedio y la
 * ganancia sin vender que muestra, vía `costoConComision` de la fila del tablero, que sale de `costoAbiertoConComisionDe` en posiciones-calculo.ts)
 * usa el costo CON comisión; la
 * asignación REAL (`construir.ts` → `asignacion_venta.costoBase`), la posición, la hoja y el tablero guardan y muestran el costo SIN ella, con las
 * comisiones aparte en su columna (la hoja y el tablero muestran además el costo promedio con comisión, solo como presentación: su modelo de
 * ganancia y su cuadre siguen sobre el costo sin ella). Por eso la ganancia realizada de una venta simulada y la realizada del tablero no se calculan sobre la misma base.
 * Puro.
 */
import { Prisma } from "@prisma/client";

export interface CostoDeLote {
  readonly costoTotal: Prisma.Decimal;
  readonly comision: Prisma.Decimal;
}

const ESCALA = 4;

export const costoDelLote = (l: CostoDeLote): Prisma.Decimal => l.costoTotal.add(l.comision);

export const costoSinComisionDelLote = (l: Pick<CostoDeLote, "costoTotal">): Prisma.Decimal => l.costoTotal;

/**
 * El costo CON comisión de lo que queda de un lote abierto: lo que queda de la base sin comisión (costoTotal menos el costo base ya
 * asignado a las ventas) más la parte de la comisión que le toca a las acciones que quedan (proporcional a la cantidad). Un lote sin
 * vender da `costoDelLote`.
 */
export function costoAbiertoDelLote(l: CostoDeLote & { readonly cantidad: bigint }, queda: bigint, costoBaseYaAsignado: Prisma.Decimal): Prisma.Decimal {
  return costoAbiertoConComisionDe(l.costoTotal.sub(costoBaseYaAsignado), l, queda);
}

/**
 * Lo mismo que `costoAbiertoDelLote` cuando quien llama ya tiene la base SIN comisión de lo que queda (`costoSinComisionQueQueda`: el costo
 * del lote menos lo ya asignado, como lo lleva `posiciones()`): le suma la parte de la comisión que le toca a las acciones que quedan.
 */
export function costoAbiertoConComisionDe(costoSinComisionQueQueda: Prisma.Decimal, l: Pick<CostoDeLote, "comision"> & { readonly cantidad: bigint }, queda: bigint): Prisma.Decimal {
  const comisionQueDa = l.comision.mul(queda.toString()).div(l.cantidad.toString()).toDecimalPlaces(ESCALA, Prisma.Decimal.ROUND_HALF_EVEN);
  return costoSinComisionQueQueda.add(comisionQueDa);
}
