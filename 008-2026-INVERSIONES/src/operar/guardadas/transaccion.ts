/**
 * La transacción única de las simulaciones guardadas (D-038, R0): el ÚNICO módulo con SAVEPOINT.
 * Lo que se lee y lo que se guarda comparten UNA transacción REPEATABLE READ (una sola foto, una sola now()):
 *   SAVEPOINT lectura → SET TRANSACTION READ ONLY → leer(cliente de la foto) → centinela SELECT 1
 *   → ROLLBACK TO SAVEPOINT lectura (vuelve a lectura-escritura) → guardar(tx, hecho).
 * - La lectura es de solo lectura: la base rechaza cualquier escritura (25006), también desde un `enSoloLectura` anidado
 *   (PostgreSQL acepta repetir SET TRANSACTION READ ONLY) y desde un `$transaction([...])` de lista (cliente de la foto).
 * - Si `leer` lanza, `guardar` no corre. Si la lectura dejó la transacción abortada (un error de base tragado, 25P02), el
 *   centinela lo detecta ANTES de salir del savepoint y no se guarda (ROLLBACK TO la habría "curado" en silencio).
 * - Las partes OPCIONALES (D12) leen con `opcional`: su propio SAVEPOINT interno; si fallan se vuelve a él, la transacción
 *   sigue sana y se devuelve qué se degradó (solo el nombre del error, nunca el mensaje ni el DETAIL).
 * Nota: `opcional` no es para correr en paralelo sobre la misma conexión (los savepoints se anidan en orden).
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { clienteDeLaFoto } from "@/ia/evaluacion/exportar/foto";
import type { TxGuardado } from "./tx-guardado";

export const OPCIONES_TRANSACCION = Object.freeze({
  isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
  timeout: 30_000,
  maxWait: 10_000,
});

/** Lo que `leer` y `guardar` ven: la transacción (o el cliente de la foto, que la envuelve). */
type ConRaw = Pick<Prisma.TransactionClient, "$executeRawUnsafe">;

export type { TxGuardado };

/** Lee en la foto de solo lectura y guarda en la MISMA transacción, ya de lectura-escritura. */
export async function enFotoYGuardar<H, R>(
  db: PrismaClient,
  leer: (cliente: PrismaClient) => Promise<H>,
  guardar: (tx: TxGuardado, hecho: H) => Promise<R>,
): Promise<R> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SAVEPOINT lectura`;
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const hecho = await leer(clienteDeLaFoto(tx));
    await tx.$queryRaw`SELECT 1`;
    await tx.$executeRaw`ROLLBACK TO SAVEPOINT lectura`;
    // El ÚNICO cast a TxGuardado del código: aquí `tx` ya es la transacción de lectura-escritura de esta misma foto.
    return guardar(tx as TxGuardado, hecho);
  }, OPCIONES_TRANSACCION);
}

export type ResultadoOpcional<T> = { readonly ok: true; readonly valor: T } | { readonly ok: false; readonly error: string };

let contador = 0;

/** SOLO el nombre del error (y su código si lo trae): nunca el mensaje, que puede llevar el DETAIL de la base. */
function nombreDelError(e: unknown): string {
  if (!(e instanceof Error)) return "desconocido";
  const codigo = (e as { code?: unknown }).code;
  return typeof codigo === "string" ? `${e.name}:${codigo}` : e.name;
}

/** Corre `fn` en su propio SAVEPOINT: si falla vuelve a él y devuelve qué se degradó; la transacción sigue sana. */
export async function opcional<T>(tx: ConRaw, fn: () => Promise<T>): Promise<ResultadoOpcional<T>> {
  contador += 1;
  const punto = `opcional_${contador}`; // solo dígitos y letras fijas: seguro de interpolar
  await tx.$executeRawUnsafe(`SAVEPOINT ${punto}`);
  try {
    const valor = await fn();
    await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${punto}`);
    return { ok: true, valor };
  } catch (e) {
    await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${punto}`);
    await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${punto}`);
    return { ok: false, error: nombreDelError(e) };
  }
}
