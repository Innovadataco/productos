// PUNTA-REV M2 · los pesos y el signo de la zona de decisión redondean desde Decimal, a centavos y con ROUND_HALF_UP: 0,015 es $ 0,02 (con
// Number().toFixed(2) salía $ 0,01 porque 0,015 en binario queda un pelo abajo). Y lo que ya estaba a centavos no cambia. Datos inventados.
import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { pctEscenario, pesos, pesosAbs, porcentajeDe, signoDe } from "@/app/operar/decision/formato";
import { numero } from "@/app/tablero/formato";

/** El `pesos` de antes (Number().toFixed): el oráculo de «lo que ya estaba a centavos no cambia». */
function pesosAnterior(valor: string): string {
  const v = Number(valor);
  if (!Number.isFinite(v)) return "—";
  const redondeado = Number(Math.abs(v).toFixed(2));
  const sinCeros = (e: string): string => (e.includes(",") ? e.replace(/0+$/, "").replace(/,$/, "") : e);
  return `${v < 0 && redondeado !== 0 ? "−" : ""}$ ${sinCeros(numero(redondeado, 2))}`;
}

describe("pesos · el medio centavo sube (ROUND_HALF_UP) desde el texto decimal", () => {
  it.each([
    ["0.015", "$ 0,02"],
    ["0.025", "$ 0,03"],
    ["1.005", "$ 1,01"],
    ["2.675", "$ 2,68"],
    ["100.015", "$ 100,02"],
    ["0.005", "$ 0,01"],
    ["1234.565", "$ 1.234,57"],
  ])("%s se dice %s", (valor, esperado) => {
    expect(pesos(valor)).toBe(esperado);
  });
  it("con signo: el medio centavo se aleja de cero y lo que redondea a cero no lleva signo", () => {
    expect(pesos("-0.015")).toBe("−$ 0,02");
    expect(pesos("-1.005")).toBe("−$ 1,01");
    expect(pesos("-0.004")).toBe("$ 0");
    expect(pesos("-0")).toBe("$ 0");
    expect(pesosAbs("-0.015")).toBe("$ 0,02");
  });
  it("sin ceros a la derecha y con miles en punto", () => {
    expect(pesos("2.50")).toBe("$ 2,5");
    expect(pesos("2.00")).toBe("$ 2");
    expect(pesos("4613.27")).toBe("$ 4.613,27");
    expect(pesos("1234567.8")).toBe("$ 1.234.567,8");
  });
  it("lo que no es un número es «—» (como antes)", () => {
    for (const malo of ["abc", "NaN", "Infinity"]) expect(pesos(malo), malo).toBe("—");
  });
  it("el vacío y el blanco no son un monto: «—», nunca «$ 0» (un dato que falta no es cero)", () => {
    for (const vacio of ["", " ", "   ", "\t"]) {
      expect(pesos(vacio), JSON.stringify(vacio)).toBe("—");
      expect(pesosAbs(vacio), JSON.stringify(vacio)).toBe("—");
    }
    expect(pesos("0")).toBe("$ 0");
    expect(pesos("0.00")).toBe("$ 0");
  });
  it("lo que ya estaba a centavos sale igual que antes (de 0,00 a 300,00 y varios cientos de miles)", () => {
    const distintos: string[] = [];
    const probar = (cent: number) => {
      const texto = `${Math.trunc(cent / 100)}.${String(cent % 100).padStart(2, "0")}`;
      if (pesos(texto) !== pesosAnterior(texto) || pesos(`-${texto}`) !== pesosAnterior(`-${texto}`)) distintos.push(texto);
    };
    for (let c = 0; c <= 30_000; c++) probar(c);
    for (let c = 461_327; c <= 461_327 + 5_000; c++) probar(c);
    for (const c of [99_999_999, 100_000_000, 123_456_789]) probar(c);
    expect(distintos).toEqual([]);
  });
});

describe("signoDe · el signo del valor ya redondeado con la misma regla", () => {
  it.each([["0.004", 0], ["-0.004", 0], ["0.005", 1], ["-0.005", -1], ["0.015", 1], ["-0.015", -1], ["0", 0], ["-0", 0], ["12.5", 1], ["-12.5", -1]])("%s es %i", (valor, signo) => {
    expect(signoDe(valor)).toBe(signo);
  });
});

describe("porcentajeDe · una fracción como porcentaje con decimales fijos, desde Decimal (T4)", () => {
  const f = (v: string) => new Prisma.Decimal(v);
  it("el medio se aleja de cero: 0,00125 con 2 decimales es «0,13 %» (0,125 sube)", () => {
    expect(porcentajeDe(f("0.00125"), 2, false)).toBe("0,13 %");
    expect(porcentajeDe(f("-0.00125"), 2, false)).toBe("−0,13 %");
  });
  it("lo que redondea a cero no lleva signo: −0,000004 con 2 decimales es «0,00 %»", () => {
    expect(porcentajeDe(f("-0.000004"), 2, false)).toBe("0,00 %");
    expect(porcentajeDe(f("-0.000004"), 2, true)).toBe("0,00 %");
  });
  it("con signo y 1 decimal: ±0,017 es «+1,7 %» y «−1,7 %», con el menos U+2212", () => {
    expect(porcentajeDe(f("0.017"), 1, true)).toBe("+1,7 %");
    const menos = porcentajeDe(f("-0.017"), 1, true);
    expect(menos).toBe("−1,7 %");
    expect(menos.codePointAt(0)).toBe(0x2212);
  });
  it("el cero con signo es «0,0 %», sin «+»; y sin conSigno lo positivo no lleva «+»", () => {
    expect(porcentajeDe(f("0"), 1, true)).toBe("0,0 %");
    expect(porcentajeDe(f("0.017"), 1, false)).toBe("1,7 %");
  });
});

describe("pctEscenario · el % de la señal 8, desde el TEXTO Decimal (B5): mitad hacia arriba exacta, sin float", () => {
  it.each([
    ["52.00", "52 %"], ["28.50", "29 %"], ["28.49", "28 %"], ["52.50", "53 %"], ["0.50", "1 %"], ["1.00", "1 %"], ["98.50", "99 %"], ["99.49", "99 %"],
  ])("%s es «%s»", (texto, dicho) => {
    expect(pctEscenario(texto)).toBe(dicho);
  });
  it.each([["99.50"], ["99.99"], ["100.00"], ["100"]])("%s es «más de 99 %» (nunca «100 %»)", (texto) => {
    expect(pctEscenario(texto)).toBe("más de 99 %");
  });
  it.each([["0.49"], ["0.00"], ["0"], ["0.01"]])("%s es «menos de 1 %» (nunca «0 %»)", (texto) => {
    expect(pctEscenario(texto)).toBe("menos de 1 %");
  });
  it("un texto que no es un número finito no inventa una cifra: «—»", () => {
    for (const malo of ["abc", "", "   ", "NaN", "Infinity"]) expect(pctEscenario(malo), malo).toBe("—");
  });
  it("no pasa por el float: el borde 28,50 (que como número es 0,285 × 100 = 28,499999…) da 29", () => {
    expect(Math.round(0.285 * 100)).toBe(28);
    expect(pctEscenario("28.50")).toBe("29 %");
    expect(pctEscenario(String(0.285 * 100))).toBe("28 %"); // el flotante ya llegó mal escrito: aquí no hay nada que arreglar
  });
});
