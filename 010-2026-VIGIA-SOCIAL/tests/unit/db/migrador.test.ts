/** La conexión de los comandos: con la URL del migrador y en una sola transacción. */
import { afterEach, describe, expect, test, vi } from "vitest";
import { conMigrador } from "@/db/migrador";
import { ErrorMostrable } from "@/errores";

const URL_INVENTADA = "postgresql://vs010_migrador:clave-inventada@localhost/vigia_dev";

function clienteFalso() {
  const tx = {};
  const db = {
    $transaction: vi.fn(async (fn: (t: object) => Promise<unknown>, _opciones?: object) => fn(tx)),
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

  test("la transacción dura más que tres esperas de candado seguidas", async () => {
    vi.stubEnv("VIGIA_URL_MIGRADOR", URL_INVENTADA);
    const { db, crear } = clienteFalso();
    await conMigrador(async () => "hecho", crear);
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), { timeout: 15_000 });
  });

  test("desconecta también si falla", async () => {
    vi.stubEnv("VIGIA_URL_MIGRADOR", URL_INVENTADA);
    const { db, crear } = clienteFalso();
    await expect(conMigrador(async () => Promise.reject(new Error("fallo inventado")), crear)).rejects.toThrow("fallo");
    expect(db.$disconnect).toHaveBeenCalledOnce();
  });

  test("si falla al desconectar avisa y devuelve el resultado: el cambio ya está confirmado", async () => {
    vi.stubEnv("VIGIA_URL_MIGRADOR", URL_INVENTADA);
    const aviso = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const { db, crear } = clienteFalso();
    db.$disconnect.mockRejectedValueOnce(new Error(`detalle con ${URL_INVENTADA}`));
    await expect(conMigrador(async () => "hecho", crear)).resolves.toBe("hecho");
    const escrito = aviso.mock.calls.map(([linea]) => String(linea)).join("");
    expect(escrito).toMatch(/desconectar/);
    expect(escrito).not.toContain("clave-inventada");
    aviso.mockRestore();
  });

  test("si además falla al desconectar, no tapa el error original", async () => {
    vi.stubEnv("VIGIA_URL_MIGRADOR", URL_INVENTADA);
    const aviso = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const { db, crear } = clienteFalso();
    db.$disconnect.mockRejectedValueOnce(new Error("al desconectar"));
    await expect(conMigrador(async () => Promise.reject(new Error("fallo original")), crear)).rejects.toThrow(
      "fallo original",
    );
    aviso.mockRestore();
  });

  test("que falte la variable es un error que se puede mostrar", async () => {
    vi.stubEnv("VIGIA_URL_MIGRADOR", "");
    await expect(conMigrador(async () => 1, clienteFalso().crear)).rejects.toBeInstanceOf(ErrorMostrable);
  });

  test("sin la variable no conecta, ni usa DATABASE_URL", async () => {
    vi.stubEnv("VIGIA_URL_MIGRADOR", "");
    vi.stubEnv("DATABASE_URL", URL_INVENTADA);
    const { crear } = clienteFalso();
    await expect(conMigrador(async () => 1, crear)).rejects.toThrow(/VIGIA_URL_MIGRADOR/);
    expect(crear).not.toHaveBeenCalled();
  });
});
