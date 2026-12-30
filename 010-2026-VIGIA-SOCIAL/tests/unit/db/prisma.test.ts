/** El cliente global: se crea al primer uso y exige DATABASE_URL. No abre ninguna conexión. */
import { afterEach, describe, expect, test, vi } from "vitest";

const URL_INVENTADA = "postgresql://u:clave-inventada@127.0.0.1:1/vigia_test";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("obtenerPrisma", () => {
  test("sin DATABASE_URL falla con un mensaje claro, también desde conCliente", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const { obtenerPrisma } = await import("@/db/prisma");
    const { conCliente } = await import("@/db/con-cliente");
    const cliente = [8, 4, 4, 4, 12].map((largo) => "c".repeat(largo)).join("-");

    expect(() => obtenerPrisma()).toThrow(/Falta DATABASE_URL/);
    await expect(conCliente(cliente, cliente, async () => "no llega")).rejects.toThrow(/Falta DATABASE_URL/);
  });

  test("crea un solo cliente y lo reutiliza", async () => {
    vi.stubEnv("DATABASE_URL", URL_INVENTADA);
    const { obtenerPrisma } = await import("@/db/prisma");

    expect(obtenerPrisma()).toBe(obtenerPrisma());
  });
});
