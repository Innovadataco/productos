import { afterEach, describe, expect, test, vi } from "vitest";
import { inicioDelMesSiguienteUtc, inicioDelMesUtc } from "@/gasto/mes";

const f = (iso: string) => new Date(iso);

afterEach(() => {
  vi.unstubAllEnvs();
});

// Una zona a cada lado de UTC: con hora local el mes saldría corrido aunque la máquina esté en UTC.
describe.each(["Pacific/Kiritimati", "Pacific/Pago_Pago"])("mes UTC con la zona %s", (zona) => {
  test.each([
    ["2030-03-15T12:34:56.789Z", "2030-03-01", "2030-04-01"],
    ["2030-03-01T00:00:00.000Z", "2030-03-01", "2030-04-01"],
    ["2030-03-31T23:59:59.999Z", "2030-03-01", "2030-04-01"],
    ["2030-12-31T23:59:59.999Z", "2030-12-01", "2031-01-01"],
    ["2031-01-01T00:00:00.000Z", "2031-01-01", "2031-02-01"],
    ["2028-02-29T10:00:00.000Z", "2028-02-01", "2028-03-01"],
  ])("%s", (fecha, inicio, siguiente) => {
    vi.stubEnv("TZ", zona);
    expect(f(fecha).getTimezoneOffset()).not.toBe(0);
    expect(inicioDelMesUtc(f(fecha))).toEqual(f(`${inicio}T00:00:00.000Z`));
    expect(inicioDelMesSiguienteUtc(f(fecha))).toEqual(f(`${siguiente}T00:00:00.000Z`));
  });
});

describe("entradas", () => {
  test.each([inicioDelMesUtc, inicioDelMesSiguienteUtc])("una fecha inválida lanza (%o)", (funcion) => {
    expect(() => funcion(f("nada"))).toThrow(RangeError);
  });

  test("no toca la fecha recibida", () => {
    const fecha = f("2030-03-15T12:00:00.000Z");
    inicioDelMesUtc(fecha);
    inicioDelMesSiguienteUtc(fecha);
    expect(fecha).toEqual(f("2030-03-15T12:00:00.000Z"));
  });
});
