/**
 * Los tres bloqueos de un cliente, siempre en este orden: lectura, análisis y conexión. Quien ya tiene uno puede
 * pedir los siguientes, nunca los anteriores: así un comando no se cruza con el agente ni con la web.
 *
 * La fila del cliente va antes que los tres, en `cliente:baja` y en `x:cambiar-cuenta`: quien la quiera la pide primero. Detrás quedan el ciclo
 * «avisar» (`vs010_aviso_turno`) y, al final, las filas del pico.
 */
import { bloquearConexion } from "@/conexion-x/base-comun";
import type { Transaccion } from "@/db/con-cliente";

/**
 * `FOR NO KEY UPDATE` y no `FOR UPDATE`: las llaves foráneas hacia el cliente no la esperan, así que no frena el corte
 * de la conexión, ni a la web que desconecta, ni al agente que escribe.
 */
export async function tomarFilaDelCliente(tx: Transaccion, clienteId: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM cliente WHERE id = ${clienteId}::text::uuid FOR NO KEY UPDATE`;
}

export async function tomarCandadosDelCliente(tx: Transaccion, clienteId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'vs010:lectura:' || ${clienteId}::uuid::text, 0))`;
  await tx.$executeRaw`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'vs010:analisis:' || ${clienteId}::uuid::text, 0))`;
  await bloquearConexion(tx, clienteId);
}
