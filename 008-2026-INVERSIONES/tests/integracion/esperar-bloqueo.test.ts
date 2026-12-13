// D-039 E3' T8 · prueba de control de apoyo/esperar-bloqueo: sin bloqueo real, la sonda NO da por bloqueada a B (vence a los 5 s).
// Una B que ya terminó no está bloqueada por nadie; una prueba que solo durmiera daría verde igual. Datos: solo pids.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { exigirBaseDePruebas } from "./apoyo/base-de-pruebas";
import { esperarBloqueo, LIMITE_SONDA_MS } from "./apoyo/esperar-bloqueo";

const db = new PrismaClient();

beforeAll(async () => {
  await exigirBaseDePruebas(db);
});
afterAll(async () => {
  await db.$disconnect();
});

describe("esperarBloqueo · control", () => {
  it("con A ya confirmada y B sin esperar a nadie, vence a los 5 s y lanza", async () => {
    const pidA = await db.$transaction(async (tx) => (await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0]!.pid);
    const otra = new PrismaClient();
    try {
      const pidB = (await otra.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0]!.pid;
      const t0 = performance.now();
      await expect(esperarBloqueo(pidB, pidA)).rejects.toThrow(/no quedó bloqueada/);
      expect(performance.now() - t0).toBeGreaterThanOrEqual(LIMITE_SONDA_MS - 100);
    } finally {
      await otra.$disconnect();
    }
  });

  it("rechaza pids que no sean enteros mayores que 0 (sin esperar los 5 s)", async () => {
    const t0 = performance.now();
    for (const [b, a] of [[Number.NaN, 1], [1.5, 1], [0, 0], [0, 1], [1, 0], [-1, 1]] as const) {
      await expect(esperarBloqueo(b, a)).rejects.toThrow(/enteros mayores que 0/);
    }
    expect(performance.now() - t0).toBeLessThan(1_000);
  });
});
