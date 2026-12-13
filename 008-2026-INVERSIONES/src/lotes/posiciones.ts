import "server-only";
/**
 * Posición viva por especie (INV-SPEC-12), la parte que LEE la base: una sola foto (REPEATABLE READ) de lotes, ventas y asignaciones y el
 * cálculo de `posiciones-calculo.ts` (puro, sin base), que se reexporta aquí para quien ya importaba de este archivo (HOJA-SEC B1).
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { costoSinComisionDelLote } from "./costo";
import { calcularPosiciones, type AsignacionLeida, type LoteLeido, type ResultadoPosiciones, type VentaLeida } from "./posiciones-calculo";

export { calcularPosiciones } from "./posiciones-calculo";
export type { AsignacionLeida, Leido, LoteLeido, Posicion, ResultadoPosiciones, VentaLeida } from "./posiciones-calculo";

/**
 * Lee lotes, ventas y asignaciones de una sola foto (REPEATABLE READ): si una construcción confirma entre las
 * tres lecturas, no se ve un lote sin sus asignaciones ni una asignación sin su lote.
 */
async function leer(db: PrismaClient, conComision: boolean) {
  const [lotes, ventas, asignaciones] = await db.$transaction([
    db.lote.findMany({ select: { id: true, instrumentoId: true, fechaCompra: true, cantidad: true, costoTotal: true, ...(conComision ? { comision: true } : {}), instrumento: { select: { nemotecnico: true } } } }),
    db.orden.findMany({ where: { lado: "VENTA", estado: "APROBADO", cantidadCompletada: { gt: 0n } }, select: { id: true, instrumentoId: true, fechaOperacion: true, cantidadCompletada: true } }),
    db.asignacionVenta.findMany({ select: { ordenVentaId: true, loteId: true, cantidad: true, costoBase: true, lote: { select: { instrumentoId: true } }, ordenVenta: { select: { instrumentoId: true } } } }),
  ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  return {
    lotes: lotes.map((l): LoteLeido => ({ id: l.id, instrumentoId: l.instrumentoId, nemotecnico: l.instrumento.nemotecnico, fechaCompra: l.fechaCompra, cantidad: l.cantidad, costo: costoSinComisionDelLote(l), ...(l.comision === undefined ? {} : { comision: l.comision }) })),
    ventas: ventas.map((v): VentaLeida => ({ id: v.id, instrumentoId: v.instrumentoId, fecha: v.fechaOperacion, cantidad: v.cantidadCompletada })),
    asignaciones: asignaciones.map((a): AsignacionLeida => ({
      ventaId: a.ordenVentaId, loteId: a.loteId, cantidad: a.cantidad, costoBase: a.costoBase, especieLote: a.lote.instrumentoId, especieVenta: a.ordenVenta.instrumentoId,
    })),
  };
}

export interface OpcionesPosiciones {
  /**
   * Lee también la comisión de compra de cada lote para dar `costoVivoConComision` (el simulador y el costo promedio de la hoja y del tablero). Por
   * omisión NO: el rol de la IA (inv_ia) no tiene permiso sobre esa columna (docker/migrador/privilegios.sql) y sus lecturas no la usan.
   */
  readonly conComision?: boolean;
}

/** Posiciones con cantidad > 0. Las especies incompletas quedan fuera y se informan. */
export async function posiciones(db: PrismaClient, opciones: OpcionesPosiciones = {}): Promise<ResultadoPosiciones> {
  return calcularPosiciones(await leer(db, opciones.conComision === true));
}
