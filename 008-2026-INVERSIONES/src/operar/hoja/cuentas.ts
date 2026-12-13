/**
 * Las cuentas de UNA especie que comparten el encabezado y el historial de la hoja de vida, todas sobre `DatosEspecie` y todas
 * con la cuenta del tablero (src/tablero/realizada.ts): nada se calcula dos veces. Puro.
 */
import { Prisma } from "@prisma/client";
import { realizadaPorEspecieDe, type AsignacionDeVenta, type FraccionDeEscision } from "../../tablero/realizada";
import type { DatosEspecie } from "./tipos";

const CERO = new Prisma.Decimal(0);
export const suma = (xs: readonly Prisma.Decimal[]): Prisma.Decimal => xs.reduce((s, x) => s.add(x), CERO);

/** Las asignaciones con el total y la cantidad de su venta; una cuya venta no está entre las órdenes leídas no entra. */
export function asignacionesDeVenta(d: DatosEspecie): AsignacionDeVenta[] {
  const ventas = new Map(d.ordenes.filter((o) => o.lado === "VENTA").map((o) => [o.id, o]));
  return d.asignaciones.flatMap((a) => {
    const v = ventas.get(a.ordenVentaId);
    if (v === undefined || v.cantidad <= 0n) return [];
    return [{ ordenVentaId: a.ordenVentaId, instrumentoId: d.instrumento.id, cantidad: a.cantidad, costoBase: a.costoBase, totalInvertido: v.totalInvertido, cantidadCompletada: v.cantidad }];
  });
}

export const fraccionesDeEscision = (d: DatosEspecie): FraccionDeEscision[] =>
  d.dividendos.filter((x) => x.tipo === "FRACCION_ESCISION").map((x) => ({ instrumentoId: d.instrumento.id, montoNeto: x.montoNeto }));

/** Lo realizado: ventas FIFO y fracciones de escisión (la cuenta del tablero). */
export const realizadoDe = (d: DatosEspecie): Prisma.Decimal =>
  realizadaPorEspecieDe(asignacionesDeVenta(d), fraccionesDeEscision(d)).get(d.instrumento.id) ?? CERO;

/** Los dividendos netos recibidos, sin las fracciones de escisión. */
export const dividendosDe = (d: DatosEspecie): Prisma.Decimal => suma(d.dividendos.filter((x) => x.tipo !== "FRACCION_ESCISION").map((x) => x.montoNeto));

/** Las comisiones de las compras y ventas aprobadas. */
export const comisionesDe = (d: DatosEspecie): Prisma.Decimal => suma(d.ordenes.map((o) => o.comision));

export const hayMovimientos = (d: DatosEspecie): boolean => d.ordenes.length > 0 || d.lotes.length > 0 || d.dividendos.length > 0;
