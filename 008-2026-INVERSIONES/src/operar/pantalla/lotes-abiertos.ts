import "server-only";
/**
 * S5a · los lotes ABIERTOS de una especie (lo que queda de cada lote tras las ventas ya asignadas), para el costo FIFO de una
 * venta simulada (`asignarFifo` de src/lotes/fifo.ts). Solo lectura, de una sola foto (REPEATABLE READ, como
 * src/lotes/posiciones.ts): no se ve un lote sin sus asignaciones. No escribe nada ni importa módulos que escriban.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { costoAbiertoDelLote } from "@/lotes/costo";
import type { LoteFifo } from "@/lotes/tipos";

export async function leerLotesAbiertos(db: PrismaClient, instrumentoId: string): Promise<LoteFifo[]> {
  const [lotes, asignaciones] = await db.$transaction(
    [
      db.lote.findMany({ where: { instrumentoId }, select: { id: true, fechaCompra: true, cantidad: true, costoTotal: true, comision: true } }),
      db.asignacionVenta.findMany({ where: { lote: { instrumentoId } }, select: { loteId: true, cantidad: true, costoBase: true } }),
    ],
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
  const vendido = new Map<string, { cantidad: bigint; costo: Prisma.Decimal }>();
  for (const a of asignaciones) {
    const previo = vendido.get(a.loteId) ?? { cantidad: 0n, costo: new Prisma.Decimal(0) };
    vendido.set(a.loteId, { cantidad: previo.cantidad + a.cantidad, costo: previo.costo.add(a.costoBase) });
  }
  return lotes.flatMap((l): LoteFifo[] => {
    const v = vendido.get(l.id) ?? { cantidad: 0n, costo: new Prisma.Decimal(0) };
    const queda = l.cantidad - v.cantidad;
    return queda > 0n ? [{ id: l.id, fechaCompra: l.fechaCompra, cantidad: queda, costo: costoAbiertoDelLote(l, queda, v.costo) }] : [];
  });
}
