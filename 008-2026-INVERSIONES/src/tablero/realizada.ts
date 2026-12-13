/**
 * El resultado realizado por venta (INV-SPEC-15), puro. Una venta se reparte en una o más asignaciones FIFO (una por lote):
 *   resultado de una asignación = ingreso prorrateado a lo asignado − costo base del lote
 *   ingreso prorrateado = total de la venta (sin comisión) × cantidad asignada / cantidad completada de la venta
 * Lo realizado de una especie es la suma de esos resultados más las fracciones de escisión (costo 0). El tablero suma por
 * especie (`realizadaPorEspecieDe`) y la hoja de vida muestra el de cada venta (`resultadosPorVenta`): la misma cuenta, una sola vez.
 */
import { Prisma } from "@prisma/client";

type Decimal = Prisma.Decimal;
const CERO = new Prisma.Decimal(0);

/** Una asignación con lo que hace falta de su venta. */
export interface AsignacionDeVenta {
  readonly ordenVentaId: string;
  /** La especie de la venta. */
  readonly instrumentoId: string;
  readonly cantidad: bigint;
  readonly costoBase: Decimal;
  /** De la orden de venta: su total SIN comisión y su cantidad completada (mayor que 0). */
  readonly totalInvertido: Decimal;
  readonly cantidadCompletada: bigint;
}

export interface FraccionDeEscision {
  readonly instrumentoId: string;
  readonly montoNeto: Decimal;
}

export function resultadoDeAsignacion(a: AsignacionDeVenta): Decimal {
  const ingreso = a.totalInvertido.mul(a.cantidad.toString()).div(a.cantidadCompletada.toString());
  return ingreso.sub(a.costoBase);
}

/** Id de la orden de venta → su resultado (suma de sus asignaciones). */
export function resultadosPorVenta(asignaciones: readonly AsignacionDeVenta[]): Map<string, Decimal> {
  return asignaciones.reduce((m, a) => m.set(a.ordenVentaId, (m.get(a.ordenVentaId) ?? CERO).add(resultadoDeAsignacion(a))), new Map<string, Decimal>());
}

/** Especie → lo realizado: sus ventas más sus fracciones de escisión. */
export function realizadaPorEspecieDe(asignaciones: readonly AsignacionDeVenta[], fracciones: readonly FraccionDeEscision[]): Map<string, Decimal> {
  const piezas = [
    ...asignaciones.map((a) => [a.instrumentoId, resultadoDeAsignacion(a)] as const),
    ...fracciones.map((f) => [f.instrumentoId, f.montoNeto] as const),
  ];
  return piezas.reduce((m, [id, v]) => m.set(id, (m.get(id) ?? CERO).add(v)), new Map<string, Decimal>());
}
