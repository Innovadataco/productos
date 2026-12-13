// Apoyo de las pruebas de concurrencia: espera a que la sesión B esté DE VERDAD bloqueada por la sesión A, preguntándole a la base
// (pg_blocking_pids), en vez de dormir un rato y suponerlo. Usa su propia conexión (la de A está ocupada por su transacción).
// No es una prueba (no termina en .test.ts). Datos: solo pids de sesiones.
import { PrismaClient } from "@prisma/client";

export const INTERVALO_SONDA_MS = 20;
export const LIMITE_SONDA_MS = 5_000;
const PID_MAX = 2_147_483_647; // tope del ::int de la consulta

/** Devuelve los ms que tardó en ver el bloqueo; lanza si a los LIMITE_SONDA_MS la sesión pidB no está bloqueada por pidA. */
export async function esperarBloqueo(pidB: number, pidA: number): Promise<number> {
  if (![pidB, pidA].every((p) => Number.isSafeInteger(p) && p > 0 && p <= PID_MAX)) throw new Error("esperarBloqueo: los pids deben ser enteros mayores que 0");
  const sonda = new PrismaClient();
  const inicio = performance.now();
  try {
    for (;;) {
      const filas = await sonda.$queryRaw<{ bloqueadores: number[] }[]>`SELECT pg_blocking_pids(${pidB}::int) AS bloqueadores`;
      if (filas[0]?.bloqueadores.includes(pidA)) return performance.now() - inicio;
      if (performance.now() - inicio >= LIMITE_SONDA_MS) throw new Error(`esperarBloqueo: la sesión ${pidB} no quedó bloqueada por la ${pidA} en ${LIMITE_SONDA_MS} ms`);
      await new Promise((r) => setTimeout(r, INTERVALO_SONDA_MS));
    }
  } finally {
    await sonda.$disconnect();
  }
}
