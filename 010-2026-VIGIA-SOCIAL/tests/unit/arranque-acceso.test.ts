/**
 * Lo que el arranque de la web hace con las llaves de acceso (§2.1), con las comprobaciones de la base simuladas. La del
 * rol de ingreso contra la base real: tests/integracion/cuenta-comandos.test.ts.
 */
import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import { comprobarBaseAlArrancar, comprobarIngresoAlArrancar } from "@/db/arranque";
import { ErrorMostrable } from "@/errores";
import { register } from "@/instrumentation";

vi.mock("@/db/arranque", () => ({ comprobarBaseAlArrancar: vi.fn(), comprobarIngresoAlArrancar: vi.fn() }));

const app = vi.mocked(comprobarBaseAlArrancar);
const ingreso = vi.mocked(comprobarIngresoAlArrancar);
let terminar: MockInstance<typeof process.exit>;
let errores: MockInstance<typeof process.stderr.write>;
let salida: MockInstance<typeof process.stdout.write>;

beforeEach(() => {
  terminar = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
  errores = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  salida = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  app.mockReset().mockResolvedValue(undefined);
  ingreso.mockReset().mockResolvedValue(undefined);
  for (const variable of ["VIGIA_PUERTO", "VIGIA_NIVEL_LOG", "VIGIA_VITRINA", "VIGIA_SESION_VIDA_MIN"]) {
    vi.stubEnv(variable, "");
  }
  vi.stubEnv("VIGIA_SESION_INACTIVIDAD_MIN", "");
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  configurar("", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function configurar(rpId: string, origen: string): void {
  vi.stubEnv("VIGIA_RP_ID", rpId);
  vi.stubEnv("VIGIA_ORIGEN", origen);
}
const escrito = (espia: MockInstance) => espia.mock.calls.map(([linea]) => String(linea)).join("");
const COMPLETA = ["vigia.example", "https://vigia.example"] as const;

describe("configuración de acceso al arrancar", () => {
  test.each([
    ["las dos", "", "", ["VIGIA_RP_ID", "VIGIA_ORIGEN"]],
    ["el RP ID", "", "https://vigia.example", ["VIGIA_RP_ID"]],
    ["el origen", "vigia.example", "", ["VIGIA_ORIGEN"]],
  ])("si falta(n) %s, arranca, lo dice y no exige la base de ingreso", async (_caso, rpId, origen, faltan) => {
    configurar(rpId, origen);

    await register();

    expect(terminar).not.toHaveBeenCalled();
    const lineas = escrito(salida).trim().split("\n").map((linea) => JSON.parse(linea) as Record<string, unknown>);
    expect(lineas).toMatchObject([{ nivel: "warn", faltan }]);
    expect(app.mock.calls).toEqual([["vs010_app"]]);
    expect(ingreso).not.toHaveBeenCalled();
  });

  test.each([
    ["VIGIA_ORIGEN", "vigia.example", "http://valor-secreto.example"],
    ["VIGIA_RP_ID", "Valor-Secreto.Example", "https://vigia.example"],
    ["VIGIA_RP_ID", "valor-secreto.example", "https://vigia.example"],
    ["VIGIA_ORIGEN", "", "https://valor-secreto.example/"],
  ])("con %s que no sirve no arranca: código 1, nombra la variable y no el valor", async (variable, rpId, origen) => {
    configurar(rpId, origen);
    vi.stubEnv("VIGIA_VITRINA", "1");
    vi.stubEnv("NODE_ENV", "development");

    await register();

    expect(terminar.mock.calls).toEqual([[1]]);
    expect(escrito(errores)).toMatch(new RegExp(`^La web no arranca: ${variable} `));
    expect(escrito(errores).toLowerCase()).not.toContain("secreto");
    expect(app).not.toHaveBeenCalled();
  });

  test("completa y con https, arranca sin avisos", async () => {
    configurar(...COMPLETA);

    await register();

    expect(terminar).not.toHaveBeenCalled();
    expect(escrito(salida)).toBe("");
  });

  test("con el origen http://localhost avisa que Safari podría no guardar la sesión", async () => {
    configurar("localhost", "http://localhost:5011");

    await register();

    expect(terminar).not.toHaveBeenCalled();
    expect(escrito(salida)).toMatch(/"nivel":"warn".*Safari podría no guardar la sesión/);
  });
});

describe("el rol de ingreso al arrancar", () => {
  test("con la configuración completa se comprueba, después del de la app", async () => {
    configurar(...COMPLETA);

    await register();

    expect(ingreso).toHaveBeenCalledOnce();
    expect(app.mock.invocationCallOrder[0]).toBeLessThan(ingreso.mock.invocationCallOrder[0]!);
  });

  test("si falla, no arranca", async () => {
    configurar(...COMPLETA);
    ingreso.mockRejectedValue(new ErrorMostrable("Falta VIGIA_URL_INGRESO (inventado)"));

    await register();

    expect(terminar.mock.calls).toEqual([[1]]);
    expect(escrito(errores)).toContain("La web no arranca: Falta VIGIA_URL_INGRESO");
  });

  test("la vitrina arranca sin base de ingreso, también con la configuración completa", async () => {
    configurar(...COMPLETA);
    vi.stubEnv("VIGIA_VITRINA", "1");
    vi.stubEnv("NODE_ENV", "development");

    await register();

    expect(terminar).not.toHaveBeenCalled();
    expect(app).not.toHaveBeenCalled();
    expect(ingreso).not.toHaveBeenCalled();
  });
});
