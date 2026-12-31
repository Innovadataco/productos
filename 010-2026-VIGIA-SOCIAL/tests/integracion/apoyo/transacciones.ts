/**
 * Mutaciones e intentos que no dejan rastro. Los cambios en tablas se aplican y se revisan dentro de una transacción
 * del superusuario que siempre se deshace: devolver a mano el dueño de una tabla no devuelve sus GRANT.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { expect } from "vitest";

export async function sinDejarRastro<T>(
  arranque: PrismaClient,
  aplicar: string | string[],
  revisar: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  const deshacer = new Error("deshacer");
  let resultado: T | undefined;
  await expect(
    arranque.$transaction(async (tx) => {
      for (const sentencia of [aplicar].flat()) await tx.$executeRawUnsafe(sentencia);
      resultado = await revisar(tx);
      throw deshacer;
    }),
  ).rejects.toBe(deshacer);
  return resultado as T;
}

/**
 * Dentro de una transacción del superusuario: desde aquí las políticas y los permisos son los del rol. Cambia también
 * `session_user` (no solo `current_user`), como en una conexión real: `vs010_cliente_actual()` lo mira. Se deshace con
 * `RESET SESSION AUTHORIZATION`.
 */
export async function pasarARol(
  tx: Prisma.TransactionClient,
  rol: "vs010_app" | "vs010_agente" | "vs010_ingreso" | "vs010_migrador",
  actual: { cliente?: string; usuario?: string } = {},
): Promise<void> {
  await tx.$executeRawUnsafe(`SET LOCAL SESSION AUTHORIZATION ${rol}`);
  await tx.$executeRaw`SELECT set_config('app.cliente_id', ${actual.cliente ?? ""}::text, true)`;
  await tx.$executeRaw`SELECT set_config('app.usuario_id', ${actual.usuario ?? ""}::text, true)`;
}

/** Corre una sentencia y la deshace (SAVEPOINT): dice cuántas filas tocó o por qué falló, sin abortar la transacción. */
export async function intentar(
  tx: Prisma.TransactionClient,
  sentencia: string,
): Promise<{ filas: number; error: string }> {
  await tx.$executeRawUnsafe("SAVEPOINT intento");
  try {
    return { filas: await tx.$executeRawUnsafe(sentencia), error: "" };
  } catch (error) {
    return { filas: 0, error: String(error) };
  } finally {
    await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT intento");
  }
}
