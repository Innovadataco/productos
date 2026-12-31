/**
 * `register` (arranque del servidor web) con la comprobación de la base simulada. Con procesos y roles reales lo prueba
 * tests/integracion/arranque.test.ts.
 */
import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import { comprobarBaseAlArrancar } from "@/db/arranque";
import { ErrorMostrable } from "@/errores";
import { register } from "@/instrumentation";

vi.mock("@/db/arranque", () => ({ comprobarBaseAlArrancar: vi.fn(), comprobarIngresoAlArrancar: vi.fn() }));

const comprobar = vi.mocked(comprobarBaseAlArrancar);
let terminar: MockInstance<typeof process.exit>;
let errores: MockInstance<typeof process.stderr.write>;

beforeEach(() => {
  terminar = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
  errores = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  comprobar.mockReset();
  comprobar.mockResolvedValue(undefined);
  vi.stubEnv("VIGIA_PUERTO", "");
  vi.stubEnv("VIGIA_NIVEL_LOG", "");
  vi.stubEnv("VIGIA_VITRINA", "");
  vi.stubEnv("VIGIA_SESION_VIDA_MIN", "");
  vi.stubEnv("VIGIA_SESION_INACTIVIDAD_MIN", "");
  // Sin configuración de acceso: lo que hace con ella lo prueba arranque-acceso.test.ts.
  vi.stubEnv("VIGIA_RP_ID", "");
  vi.stubEnv("VIGIA_ORIGEN", "");
  vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const escrito = () => errores.mock.calls.map(([linea]) => String(linea)).join("");

describe("register (arranque del servidor web)", () => {
  test("comprueba que la base entre como vs010_app", async () => {
    await register();

    expect(comprobar.mock.calls).toEqual([["vs010_app"]]);
    expect(terminar).not.toHaveBeenCalled();
  });

  // Con solo lanzar, `next start` queda atendiendo y responde 500.
  test("si la comprobación falla, termina el proceso con código 1 y dice el motivo", async () => {
    comprobar.mockRejectedValue(new ErrorMostrable("rol equivocado (inventado)"));

    await register();

    expect(terminar.mock.calls).toEqual([[1]]);
    expect(escrito()).toContain("La web no arranca: rol equivocado (inventado)");
  });

  test("de un error ajeno dice la clase y no su mensaje, que puede traer la URL y la clave", async () => {
    comprobar.mockRejectedValue(new TypeError("postgresql://rol:clave-inventada@base.example/x"));

    await register();

    expect(terminar.mock.calls).toEqual([[1]]);
    expect(escrito()).toBe("La web no arranca: error no previsto (TypeError)\n");
  });

  test("si lo que se lanza no es un Error, termina igual y no lo vuelca", async () => {
    comprobar.mockRejectedValue("texto suelto (inventado)");

    await register();

    expect(terminar.mock.calls).toEqual([[1]]);
    expect(escrito()).toBe("La web no arranca: error desconocido\n");
  });

  test.each([
    ["1", "production", "comprueba"],
    ["1", "development", "se salta"],
    ["0", "production", "comprueba"],
    ["0", "development", "comprueba"],
  ])("con VIGIA_VITRINA=%s y NODE_ENV=%s %s", async (vitrina, entorno, efecto) => {
    vi.stubEnv("VIGIA_VITRINA", vitrina);
    vi.stubEnv("NODE_ENV", entorno);

    await register();

    expect(comprobar).toHaveBeenCalledTimes(efecto === "se salta" ? 0 : 1);
  });

  test.each(["true", " 1", "1 ", "1\n", "01", "1.0", "+1", "11", "si", "on", "１", ""])(
    "VIGIA_VITRINA=%j no es la señal: comprueba",
    async (valor) => {
      vi.stubEnv("VIGIA_VITRINA", valor);
      vi.stubEnv("NODE_ENV", "development");

      await register();

      expect(comprobar).toHaveBeenCalledOnce();
    },
  );

  test("si cargar arranque-web falla, termina con código 1 y no rechaza", async () => {
    vi.resetModules();
    vi.doMock("@/arranque-web", () => {
      throw new Error("no carga (inventado)");
    });
    try {
      await expect((await import("@/instrumentation")).register()).resolves.toBeUndefined();

      expect(terminar.mock.calls).toEqual([[1]]);
      expect(escrito()).toMatch(/^La web no arranca: error no previsto \(\w+\)\n$/);
      expect(escrito()).not.toContain("no carga");
    } finally {
      vi.doUnmock("@/arranque-web");
      vi.resetModules();
    }
  });

  test("en el runtime edge no hay base que comprobar", async () => {
    vi.stubEnv("NEXT_RUNTIME", "edge");

    await register();

    expect(comprobar).not.toHaveBeenCalled();
  });

  test.each([
    ["VIGIA_NIVEL_LOG", "raro"],
    ["VIGIA_PUERTO", "0"],
    ["VIGIA_SESION_VIDA_MIN", "481"],
    ["VIGIA_SESION_INACTIVIDAD_MIN", "raro"],
  ])("con %s inválido termina y nombra la variable, también con la vitrina", async (variable, valor) => {
    vi.stubEnv("VIGIA_VITRINA", "1");
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv(variable, valor);

    await register();

    expect(terminar.mock.calls).toEqual([[1]]);
    expect(escrito()).toContain(variable);
    expect(comprobar).not.toHaveBeenCalled();
  });
});
