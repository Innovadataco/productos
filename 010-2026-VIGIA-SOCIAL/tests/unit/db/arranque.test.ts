/** La comprobación de arranque no entrega el cliente de Prisma, y la excepción de la web no llega al primer uso. */
import { afterEach, describe, expect, test, vi } from "vitest";
import { comprobarBaseAlArrancar, comprobarIngresoAlArrancar } from "@/db/arranque";
import { conCliente } from "@/db/con-cliente";
import { register } from "@/instrumentation";

const URL_SIN_NADIE = "postgresql://vs010_app:clave-inventada@127.0.0.1:1/vigia_test";
const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");

afterEach(() => vi.unstubAllEnvs());

describe("comprobarBaseAlArrancar", () => {
  test("con la base inaccesible rechaza, nombra el rol y no muestra la clave", async () => {
    vi.stubEnv("DATABASE_URL", URL_SIN_NADIE);

    const error = await comprobarBaseAlArrancar("vs010_app").catch((e: unknown) => e as Error);

    expect((error as Error).message).toMatch(/vs010_app/);
    expect((error as Error).message).not.toMatch(/clave-inventada|postgresql:/);
  });

  test("saltarse el arranque no salta el primer uso de la base", async () => {
    vi.stubEnv("DATABASE_URL", URL_SIN_NADIE);
    vi.stubEnv("VIGIA_VITRINA", "1");
    vi.stubEnv("NODE_ENV", "development");

    await expect(register()).resolves.toBeUndefined();
    await expect(conCliente(uuidDe("c"), uuidDe("f"), "ab".repeat(32), async () => "no llega")).rejects.toThrow(/vs010_app/);
  });
});

describe("comprobarIngresoAlArrancar", () => {
  test("sin VIGIA_URL_INGRESO rechaza y la nombra", async () => {
    vi.stubEnv("VIGIA_URL_INGRESO", "");

    await expect(comprobarIngresoAlArrancar()).rejects.toThrow(/^Falta VIGIA_URL_INGRESO: .*vs010_ingreso/);
  });

  test("con la base inaccesible rechaza, nombra el rol de ingreso y no muestra la clave", async () => {
    vi.stubEnv("VIGIA_URL_INGRESO", URL_SIN_NADIE.replace("vs010_app", "vs010_ingreso"));

    const error = await comprobarIngresoAlArrancar().catch((e: unknown) => e as Error);

    expect((error as Error).message).toMatch(/vs010_ingreso/);
    expect((error as Error).message).not.toMatch(/clave-inventada|postgresql:/);
  });
});
