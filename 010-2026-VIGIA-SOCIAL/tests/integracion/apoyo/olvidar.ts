/**
 * Olvidar una publicación como el agente. Hoy ningún rol de servicio puede: el permiso se devuelve y se quita dentro de la
 * misma transacción, así que nadie más lo ve ni queda. Lo olvidado sí se confirma.
 */
import type { PrismaClient } from "@prisma/client";
import type { EnTransaccion } from "@/gasto/transaccion";
import { pasarARol } from "./transacciones";

export const FIRMA_DE_OLVIDAR = "vs010_olvidar_publicacion(text, bytea, text)";
export const DEVOLVER_OLVIDAR = `GRANT EXECUTE ON FUNCTION ${FIRMA_DE_OLVIDAR} TO vs010_agente`;

const PLAZO_MS = 15_000;

export const conPermisoDeOlvidar = (arranque: PrismaClient, cliente: string): EnTransaccion => (fn) =>
  arranque.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(DEVOLVER_OLVIDAR);
    await pasarARol(tx, "vs010_agente", { cliente });
    const resultado = await fn(tx);
    await tx.$executeRawUnsafe("RESET SESSION AUTHORIZATION");
    await tx.$executeRawUnsafe(`REVOKE EXECUTE ON FUNCTION ${FIRMA_DE_OLVIDAR} FROM vs010_agente`);
    return resultado;
  }, { timeout: PLAZO_MS });
