import type { Transaccion } from "@/db/con-cliente";

/**
 * Un bloqueo por cliente hasta el fin de la transacción: lo toma toda escritura del análisis, y en SQL el borrado y la
 * baja. Va solo, antes de leer: en READ COMMITTED las sentencias siguientes ya ven lo que confirmó quien lo tenía.
 * Quien ya tiene `vs010:lectura` puede pedir este; nunca al revés.
 */
export async function bloquearAnalisis(tx: Transaccion): Promise<void> {
  await tx.$executeRaw`SELECT pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('vs010:analisis:' || vs010_cliente_actual()::text, 0))`;
}
