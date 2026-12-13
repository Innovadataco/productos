// E2' · B4 · el texto nuevo de la ayuda de la pantalla (el «?»), por orden del Líder (10:17): dice dos cosas. (1) La ganancia real se mide contra el costo promedio, con las comisiones.
// (2) NO_VERIFICADO quiere decir «historia de Yahoo, sin la verificación de la BVC», no que algo esté mal. Va en el módulo de textos de las señales. Rojo primero: el módulo no existe.
import { describe, expect, it } from "vitest";
import { AYUDA_SENALES } from "@/app/operar/decision/textos-senales";
import { prohibidasEn } from "../informe/lenguaje";

describe("la ayuda de las señales (el «?»)", () => {
  it("dice que la ganancia real se mide contra el costo promedio, con las comisiones", () => {
    expect(AYUDA_SENALES).toMatch(/ganancia real/i);
    expect(AYUDA_SENALES).toMatch(/costo promedio/i);
    expect(AYUDA_SENALES).toMatch(/comisiones/i);
  });
  it("dice que NO_VERIFICADO es «historia de Yahoo, sin la verificación de la BVC»", () => {
    expect(AYUDA_SENALES).toContain("historia de Yahoo, sin la verificación de la BVC");
    expect(AYUDA_SENALES).toMatch(/no verificad/i);
  });
  it("y que eso no quiere decir que algo esté mal", () => {
    expect(AYUDA_SENALES).toMatch(/\bno\b[^.]*(esté|está)[^.]*\bmal\b/i);
  });
  it("es un texto, no vacío, y sin lenguaje de consejo", () => {
    expect(typeof AYUDA_SENALES).toBe("string");
    expect(AYUDA_SENALES.length).toBeGreaterThan(80);
    expect(prohibidasEn(AYUDA_SENALES)).toEqual([]);
  });
});
