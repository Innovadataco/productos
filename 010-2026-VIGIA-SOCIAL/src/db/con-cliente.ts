/**
 * La única puerta a los datos de un cliente: abre una transacción, fija `app.cliente_id` SOLO para ella
 * (is_local=true) y corre la función con esa transacción. Las políticas de fila filtran por esa variable.
 *
 * Protege contra un olvido en el código, no contra una app comprometida.
 *
 * Reglas: ninguna llamada de red dentro de la función (la transacción retiene una conexión) y dentro de ella se usa
 * la transacción recibida, nunca otro cliente de Prisma.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { exigirUuid } from "@/validacion/uuid";
import { obtenerPrisma } from "./prisma";

/** La transacción que reciben las funciones. Fuera de src/db se usa este tipo, no el de Prisma. */
export type Transaccion = Prisma.TransactionClient;

const MS_POR_SEGUNDO = 1e3;
/** Cuánto se espera una conexión libre antes de fallar. */
export const ESPERA_MAXIMA_MS = 2 * MS_POR_SEGUNDO;
/** Cuánto puede durar la transacción: son cortas. */
export const PLAZO_TRANSACCION_MS = 5 * MS_POR_SEGUNDO;

export async function conCliente<T>(
  clienteId: string,
  fn: (tx: Transaccion) => Promise<T>,
  db?: Pick<PrismaClient, "$transaction">,
): Promise<T> {
  exigirUuid(clienteId, "cliente");
  return (db ?? obtenerPrisma()).$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.cliente_id', ${clienteId}::text, true)`;
      return fn(tx);
    },
    { maxWait: ESPERA_MAXIMA_MS, timeout: PLAZO_TRANSACCION_MS },
  );
}
