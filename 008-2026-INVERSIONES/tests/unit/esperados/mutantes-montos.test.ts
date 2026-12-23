// INV-SPEC-18 · F2b · SOLO PRUEBAS (verdes contra el código actual) de montos.ts: la precisión de 80 dígitos con el TEXTO EXACTO del resultado
// (un cambio a 20 dígitos hace fallar cada una de estas pruebas de operación) y la división entre cero. Datos ficticios.
import { describe, expect, it } from "vitest";
import { aCentavos, deCantidad, dividir, multiplicar, restar } from "@/esperados/montos";
import { D } from "./apoyo";

describe("multiplicar: producto exacto con más de 20 cifras significativas", () => {
  it("entero × entero de 20 cifras: 40 cifras exactas", () => {
    expect(multiplicar(D("12345678901234567890"), D("98765432109876543210")).toFixed()).toBe("1219326311370217952237463801111263526900");
  });

  it("decimales de 6 por decimales de 6: 12 enteros + 12 decimales exactos", () => {
    expect(multiplicar(D("123456789012.123456"), D("98765432109.654321")).toFixed()).toBe("12193263113652796741137.650335853376");
  });

  it("devuelve un Prisma.Decimal normal (la misma clase que entra) y no toca los operandos", () => {
    const a = D("12345678901234567890");
    const r = multiplicar(a, D("2"));
    expect(r).toBeInstanceOf(D("1").constructor);
    expect(a.toFixed()).toBe("12345678901234567890");
  });
});

describe("restar: diferencia exacta con más de 20 cifras significativas", () => {
  it("30 enteros + 6 decimales menos una millonésima: el último decimal no se pierde", () => {
    expect(restar(D("123456789012345678901234567890.123456"), D("0.000001")).toFixed()).toBe("123456789012345678901234567890.123455");
  });
});

describe("dividir: 80 dígitos significativos", () => {
  it("1 / 3 trae 80 treses (no 20)", () => {
    expect(dividir(D("1"), D("3")).toFixed()).toBe(`0.${"3".repeat(80)}`);
  });

  it("1 / 7 trae 80 dígitos del período 142857", () => {
    expect(dividir(D("1"), D("7")).toFixed()).toBe("0.14285714285714285714285714285714285714285714285714285714285714285714285714285714");
  });

  it("una división exacta no agrega dígitos: 10 / 4 = 2,5", () => {
    expect(dividir(D("10"), D("4")).toFixed()).toBe("2.5");
  });
});

describe("división entre cero (contrato): RangeError, nunca Infinity ni NaN", () => {
  it.each([["0"], ["0.000000"], ["-0"]])("dividir(1, %s) lanza RangeError «División entre cero.»", (cero) => {
    expect(() => dividir(D("1"), D(cero))).toThrow(RangeError);
    expect(() => dividir(D("1"), D(cero))).toThrow("División entre cero.");
  });

  it("0 / 0 también lanza, y 0 / 5 es cero sin error", () => {
    expect(() => dividir(D("0"), D("0"))).toThrow(RangeError);
    expect(dividir(D("0"), D("5")).toFixed()).toBe("0");
  });

  it("el mensaje no lleva valores", () => {
    try {
      dividir(D("123.45"), D("0"));
      expect.unreachable("debió lanzar");
    } catch (e) {
      expect((e as Error).message).not.toMatch(/\d{3}/);
    }
  });
});

describe("aCentavos y deCantidad", () => {
  it.each([
    ["0.005", "0.01"], ["0.045", "0.05"], ["0.004999", "0.00"], ["1050", "1050.00"], ["12193197379840870507562155.076970", "12193197379840870507562155.08"],
  ])("aCentavos(%s) = %s (mitad hacia arriba, sin perder cifras enteras)", (entrada, salida) => {
    expect(aCentavos(D(entrada)).toFixed(2)).toBe(salida);
  });

  it("deCantidad convierte un bigint de más de 2^53 sin pasar por Number", () => {
    expect(deCantidad(98765432109876543210n).toFixed()).toBe("98765432109876543210");
    expect(deCantidad(-5n).toFixed()).toBe("-5");
  });
});
