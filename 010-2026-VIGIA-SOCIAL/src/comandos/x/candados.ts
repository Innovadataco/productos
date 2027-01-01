/**
 * Los tres bloqueos de un cliente, siempre en este orden: lectura, análisis y conexión. Quien ya tiene uno puede
 * pedir los siguientes, nunca los anteriores: así un comando no se cruza con el agente ni con la web.
 */
import { bloquearConexion } from "@/conexion-x/base-comun";
import type { Transaccion } from "@/db/con-cliente";

export async function tomarCandadosDelCliente(tx: Transaccion, clienteId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'vs010:lectura:' || ${clienteId}::uuid::text, 0))`;
  await tx.$executeRaw`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'vs010:analisis:' || ${clienteId}::uuid::text, 0))`;
  await bloquearConexion(tx, clienteId);
}
