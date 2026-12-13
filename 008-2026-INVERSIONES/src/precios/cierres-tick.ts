/**
 * Los cierres que mide el verificador del tick (scripts/verificar-tick.ts): los vigentes (no retirados), en pesos, desde 2025-01-01.
 * La lectura corre en la foto de solo lectura (src/ia/evaluacion/exportar/foto.ts): una transacción REPEATABLE READ cuyo primer
 * comando es `SET TRANSACTION READ ONLY`, así que el script no puede escribir aunque corra sobre datos reales.
 * No imprime nada ni devuelve nada más que los precios (el reporte lleva solo conteos: src/precios/medir-tick.ts).
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { enFotoDeSoloLectura } from "@/ia/evaluacion/exportar/foto";

export const DESDE_CIERRES_TICK = new Date("2025-01-01T00:00:00Z");

/** La consulta de los cierres, sobre cualquier cliente (el de la foto en producción). */
export function consultarCierresDelTick(cliente: PrismaClient): Promise<{ precio: Prisma.Decimal }[]> {
  return cliente.precioCierre.findMany({
    where: { fecha: { gte: DESDE_CIERRES_TICK }, reemplazadoEn: null, moneda: "COP" },
    select: { precio: true },
  });
}

/** Los precios de los cierres, leídos dentro de la foto de solo lectura. */
export async function leerCierresDelTick(db: PrismaClient): Promise<Prisma.Decimal[]> {
  const filas = await enFotoDeSoloLectura(db, consultarCierresDelTick);
  return filas.map((f) => f.precio);
}
