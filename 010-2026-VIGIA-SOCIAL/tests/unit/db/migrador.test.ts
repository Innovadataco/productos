/** La conexión de los comandos: con la URL del migrador y en una sola transacción. */
import { afterEach, describe, expect, test, vi } from "vitest";
import { conMigrador } from "@/db/migrador";

const URL_INVENTADA = "postgresql://vs010_migrador:clave-inventada@localhost/vigia_dev";

function clienteFalso() {
  const tx = {};
  const db = {
    $transaction: vi.fn(async (fn: (t: object) => Promise<unknown>) => fn(tx)),
    $disconnect: vi.fn(async () => {}),
  };
  const crear = vi.fn((_url: string) => db as never);
  return { tx, db, crear };
}

describe("conMigrador", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("corre en una transacción con VIGIA_URL_MIGRADOR y desconecta", async () => {
    vi.stubEnv("VIGIA_URL_MIGRADOR", URL_INVENTADA);
    const { tx, db, crear } = clienteFalso();
    expect(await conMigrador(async (recibida) => (recibida === (tx as never) ? "hecho" : "otra"), crear)).toBe("hecho");
    expect(crear).toHaveBeenCalledWith(URL_INVENTADA);
    expect(db.$disconnect).toHaveBeenCalledOnce();
  });

  test("desconecta también si falla", async () => {
    vi.stubEnv("VIGIA_URL_MIGRADOR", URL_INVENTADA);
    const { db, crear } = clienteFalso();
    await expect(conMigrador(async () => Promise.reject(new Error("fallo inventado")), crear)).rejects.toThrow("fallo");
    expect(db.$disconnect).toHaveBeenCalledOnce();
  });

  test("sin la variable no conecta, ni usa DATABASE_URL", async () => {
    vi.stubEnv("VIGIA_URL_MIGRADOR", "");
    vi.stubEnv("DATABASE_URL", URL_INVENTADA);
    const { crear } = clienteFalso();
    await expect(conMigrador(async () => 1, crear)).rejects.toThrow(/VIGIA_URL_MIGRADOR/);
    expect(crear).not.toHaveBeenCalled();
  });
});
