/**
 * Mutaciones e intentos que no dejan rastro. Los cambios en tablas se aplican y se revisan dentro de una transacción
 * del superusuario que siempre se deshace: devolver a mano el dueño de una tabla no devuelve sus GRANT.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { expect } from "vitest";
import { abrirPase } from "./web";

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
 * `RESET SESSION AUTHORIZATION`. La web con persona entra además con el pase de una sesión sembrada en la transacción;
 * sin persona, sin pase.
 */
export async function pasarARol(
  tx: Prisma.TransactionClient,
  rol: "vs010_app" | "vs010_agente" | "vs010_ingreso" | "vs010_migrador",
  actual: { cliente?: string; usuario?: string } = {},
): Promise<void> {
  await tx.$executeRawUnsafe("RESET SESSION AUTHORIZATION");
  const conSesion = rol === "vs010_app" && actual.usuario;
  const pase = conSesion ? (await abrirPase(tx, actual.usuario!, actual.cliente)).pase : "";
  await tx.$executeRawUnsafe(`SET LOCAL SESSION AUTHORIZATION ${rol}`);
  await tx.$executeRaw`SELECT set_config('app.cliente_id', ${actual.cliente ?? ""}::text, true)`;
  await tx.$executeRaw`SELECT set_config('app.usuario_id', ${actual.usuario ?? ""}::text, true)`;
  await tx.$executeRaw`SELECT set_config('app.sesion', ${pase}::text, true)`;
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

/**
 * La misma transacción, avisando antes y después de cada sentencia etiquetada: para detener un comando en un punto
 * exacto o mirar con qué plazos corre. No cambia lo que se envía.
 */
export function interponer(
  tx: Prisma.TransactionClient,
  { antes, despues }: Partial<Record<"antes" | "despues", (sql: string) => Promise<unknown>>>,
): Prisma.TransactionClient {
  const envolver =
    (correr: (...args: unknown[]) => Promise<unknown>) =>
    async (partes: TemplateStringsArray, ...valores: unknown[]) => {
      const sql = partes.join("?").replace(/\s+/g, " ").trim();
      await antes?.(sql);
      const resultado = await correr(partes, ...valores);
      await despues?.(sql);
      return resultado;
    };
  return {
    $queryRaw: envolver(tx.$queryRaw.bind(tx) as never),
    $executeRaw: envolver(tx.$executeRaw.bind(tx) as never),
  } as unknown as Prisma.TransactionClient;
}
