// D-038 R2 · formato del número y de la fecha de una simulación guardada (D7). Puro.
import { describe, expect, it } from "vitest";
import { fechaHoraIso, fechaSimulacion, infoSimulacion, leerNumero, numeroSimulacion } from "@/operar/guardadas/formato";

describe("numeroSimulacion", () => {
  it.each([
    [1n, "SIM-000001"],
    [123n, "SIM-000123"],
    [999999n, "SIM-999999"],
    [10n ** 6n, "SIM-1" + "000000"],
    [12345678n, "SIM-12345678"],
  ])("%s -> %s", (n, texto) => expect(numeroSimulacion(n)).toBe(texto));

  it.each([0n, -1n])("%s es inválido y lanza", (n) => expect(() => numeroSimulacion(n)).toThrow(RangeError));
  it("lanza si no es bigint", () => expect(() => numeroSimulacion(5 as unknown as bigint)).toThrow(TypeError));
});

describe("leerNumero", () => {
  it.each([
    ["SIM-000001", 1n],
    ["SIM-999999", 999999n],
    ["SIM-1" + "000000", 10n ** 6n],
  ])("%s -> %s", (t, n) => expect(leerNumero(t)).toBe(n));
  it.each(["SIM-1", "SIM-12345", "sim-000001", "SIM-00000a", " SIM-000001", "SIM-000001\n", "SIM-000000", "SIM-", "", "SIM-٠٠٠٠٠١", "XSIM-000001"])("rechaza %j", (t) => expect(leerNumero(t)).toBeNull());
  it("rechaza lo que no es texto", () => expect(leerNumero(undefined as unknown as string)).toBeNull());
  it("ida y vuelta", () => {
    for (const n of [1n, 42n, 999999n, 10n ** 6n, 7654322n]) expect(leerNumero(numeroSimulacion(n))).toBe(n);
  });
});

describe("fechaSimulacion (UTC−5 fijo, mes corto en español, día de 2 dígitos)", () => {
  it("el ejemplo de la spec", () => {
    expect(fechaSimulacion(new Date("2026-12-04T20:26:00.000Z"))).toBe("04-dic-2026 15:26 COT");
    expect(fechaHoraIso(new Date("2026-12-04T20:26:00.000Z"))).toBe("2026-12-04T15:26:00-05:00");
  });
  it("la medianoche en COT es las 05:00 UTC", () => {
    expect(fechaSimulacion(new Date("2027-03-02T05:00:00.000Z"))).toBe("02-mar-2027 00:00 COT");
    expect(fechaHoraIso(new Date("2027-03-02T05:00:00.000Z"))).toBe("2027-03-02T00:00:00-05:00");
  });
  it("un minuto antes de la medianoche COT sigue en el día anterior", () => {
    expect(fechaSimulacion(new Date("2027-03-02T04:59:00.000Z"))).toBe("01-mar-2027 23:59 COT");
  });
  it("las 00:00 UTC ya son las 19:00 del día anterior (cambio de día y de año)", () => {
    expect(fechaSimulacion(new Date("2027-01-01T00:00:00.000Z"))).toBe("31-dic-2026 19:00 COT");
    expect(fechaHoraIso(new Date("2027-01-01T00:00:00.000Z"))).toBe("2026-12-31T19:00:00-05:00");
  });
  it("los doce meses cortos", () => {
    const meses = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
    meses.forEach((m, i) => expect(fechaSimulacion(new Date(Date.UTC(2027, i, 15, 17, 0)))).toBe(`15-${m}-2027 12:00 COT`));
  });
  it("año bisiesto", () => expect(fechaSimulacion(new Date("2028-02-29T17:05:00.000Z"))).toBe("29-feb-2028 12:05 COT"));
  it("los segundos no cuentan y no se redondea", () => expect(fechaSimulacion(new Date("2027-03-02T15:26:59.999Z"))).toBe("02-mar-2027 10:26 COT"));
  it("una fecha inválida o lo que no es Date lanza", () => {
    expect(() => fechaSimulacion(new Date("no"))).toThrow(RangeError);
    expect(() => fechaHoraIso(new Date(Number.NaN))).toThrow(RangeError);
    expect(() => fechaSimulacion("2027-03-02" as unknown as Date)).toThrow(TypeError);
  });
});

describe("infoSimulacion", () => {
  it("junta número, fecha y fechaHora", () => {
    expect(infoSimulacion(123n, new Date("2026-12-04T20:26:00.000Z"))).toEqual({ numero: "SIM-000123", fecha: "04-dic-2026 15:26 COT", fechaHora: "2026-12-04T15:26:00-05:00" });
  });
});
