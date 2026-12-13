// Fechas del panel de dividendos: el día de Colombia de un instante (UTC−5, sin horario de verano), sumas de días, meses y años sin salirse del
// calendario (el fin de mes se recorta) y «la misma época del año». Puras: todo recibe sus fechas; nada lee el reloj.
import { describe, expect, it } from "vitest";
import { accionesAFecha, accionesAntesDelEvento } from "@/dividendos/acciones-a-fecha";
import { diaAFecha, diaCot, diasEntreDias, fechaADia, mesDe, mismaEpoca, sumarDiasDia, sumarMeses } from "@/dividendos/fechas";
import type { MovimientoTenencia } from "@/plan/tenencia";

describe("diaCot · el día de Colombia de un instante", () => {
  it.each([
    ["2027-03-10T04:59:59.999Z", "2027-03-09"],
    ["2027-03-10T05:00:00.000Z", "2027-03-10"],
    ["2027-03-10T14:30:00Z", "2027-03-10"],
    ["2027-03-11T04:59:59Z", "2027-03-10"],
    ["2027-01-01T00:00:00Z", "2026-12-31"],
    ["2028-03-01T04:00:00Z", "2028-02-29"],
  ])("%s → %s", (instante, dia) => {
    expect(diaCot(new Date(instante))).toBe(dia);
  });
});

describe("diaAFecha y fechaADia", () => {
  it("van y vuelven por la medianoche UTC; un día que no existe lanza RangeError", () => {
    expect(diaAFecha("2027-03-10").toISOString()).toBe("2027-03-10T00:00:00.000Z");
    expect(fechaADia(new Date("2027-03-10T00:00:00Z"))).toBe("2027-03-10");
    for (const malo of ["2027-02-30", "27-03-10", "2027-13-01", "", "ayer"]) expect(() => diaAFecha(malo), malo).toThrow(RangeError);
  });
});

describe("sumarMeses · sin salirse del calendario", () => {
  it.each([
    ["2027-01-31", 1, "2027-02-28"],
    ["2028-01-31", 1, "2028-02-29"],
    ["2027-07-01", 6, "2028-01-01"],
    ["2027-07-01", 12, "2028-07-01"],
    ["2027-07-01", 24, "2029-07-01"],
    ["2027-12-15", 2, "2028-02-15"],
    ["2027-03-31", -1, "2027-02-28"],
    ["2027-03-31", -12, "2026-03-31"],
    ["2027-07-01", 0, "2027-07-01"],
  ])("%s %i meses → %s", (dia, meses, esperado) => {
    expect(sumarMeses(dia, meses)).toBe(esperado);
  });

  it("los meses deben ser un entero; si no, RangeError", () => {
    expect(() => sumarMeses("2027-01-01", 1.5)).toThrow(RangeError);
    expect(() => sumarMeses("2027-01-01", Number.NaN)).toThrow(RangeError);
  });
});

describe("sumarDiasDia, diasEntreDias y mesDe", () => {
  it("suma días calendario con cambio de mes y de año, y cuenta los días entre dos días con signo", () => {
    expect(sumarDiasDia("2027-12-30", 3)).toBe("2028-01-02");
    expect(sumarDiasDia("2027-03-01", -1)).toBe("2027-02-28");
    expect(diasEntreDias("2027-03-10", "2027-04-24")).toBe(45);
    expect(diasEntreDias("2027-04-24", "2027-03-10")).toBe(-45);
    expect(diasEntreDias("2027-03-10", "2027-03-10")).toBe(0);
  });

  it("mesDe da AAAA-MM", () => {
    expect(mesDe("2027-07-05")).toBe("2027-07");
  });
});

describe("mismaEpoca · el mismo día de otro año", () => {
  it("un año después y dos; el 29 de febrero cae al 28 en un año que no es bisiesto y vuelve al 29 en uno bisiesto", () => {
    expect(mismaEpoca("2027-03-15", 1)).toBe("2028-03-15");
    expect(mismaEpoca("2027-03-15", 2)).toBe("2029-03-15");
    expect(mismaEpoca("2028-02-29", 1)).toBe("2029-02-28");
    expect(mismaEpoca("2028-02-29", 4)).toBe("2032-02-29");
    expect(mismaEpoca("2027-03-15", 0)).toBe("2027-03-15");
  });
});

describe("acciones a una fecha (por operación, la regla de src/plan/tenencia.ts)", () => {
  const movs: MovimientoTenencia[] = [
    { fecha: new Date("2027-01-10T00:00:00Z"), cantidad: 100n },
    { fecha: new Date("2027-03-10T00:00:00Z"), cantidad: 50n },
    { fecha: new Date("2027-05-01T00:00:00Z"), cantidad: -30n },
  ];

  it("accionesAFecha: la operación del mismo día ya cuenta; antes de la primera compra, cero; las ventas restan", () => {
    expect(accionesAFecha(movs, "2027-01-09")).toBe(0n);
    expect(accionesAFecha(movs, "2027-01-10")).toBe(100n);
    expect(accionesAFecha(movs, "2027-03-10")).toBe(150n);
    expect(accionesAFecha(movs, "2027-05-01")).toBe(120n);
    expect(accionesAFecha(movs, "2030-01-01")).toBe(120n);
  });

  it("accionesAntesDelEvento: la tenencia al cierre del día ANTERIOR (la compra del día del evento no cobra)", () => {
    expect(accionesAntesDelEvento(movs, "2027-01-10")).toBe(0n);
    expect(accionesAntesDelEvento(movs, "2027-01-11")).toBe(100n);
    expect(accionesAntesDelEvento(movs, "2027-03-10")).toBe(100n);
    expect(accionesAntesDelEvento(movs, "2027-05-01")).toBe(150n);
  });

  it("sin movimientos, cero; con ventas de más (faltan compras cargadas) la tenencia sale negativa tal cual: quien la usa decide", () => {
    expect(accionesAFecha([], "2027-03-10")).toBe(0n);
    expect(accionesAFecha([{ fecha: new Date("2027-01-01T00:00:00Z"), cantidad: -5n }], "2027-03-10")).toBe(-5n);
  });
});
