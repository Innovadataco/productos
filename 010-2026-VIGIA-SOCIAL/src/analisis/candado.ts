import type { Transaccion } from "@/db/con-cliente";

/**
 * Un bloqueo por cliente hasta el fin de la transacción: lo toma toda escritura del análisis, y en SQL el borrado y la
 * baja. Va solo, antes de leer: en READ COMMITTED las sentencias siguientes ya ven lo que confirmó quien lo tenía.
 * Quien ya tiene `vs010:lectura` puede pedir este; nunca al revés.
 *
 * Responde falso, sin bloquear, si no hay cliente activo: con un cliente nulo la base no bloquea ni falla.
 */
export async function pedirCandado(tx: Transaccion): Promise<boolean> {
  const [fila] = await tx.$queryRaw<Array<{ activo: boolean }>>`
    SELECT cliente IS NOT NULL AS activo, pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('vs010:analisis:' || cliente::text, 0))::text AS candado
    FROM (SELECT vs010_cliente_actual() AS cliente) AS c`;
  return fila?.activo === true;
}

/** Para quien no puede seguir sin él. */
export async function bloquearAnalisis(tx: Transaccion): Promise<void> {
  if (!(await pedirCandado(tx))) throw new Error("bloquearAnalisis: sin cliente activo no hay candado");
}
