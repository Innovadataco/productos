// El encabezado fijo es el MISMO en todas las pantallas y, con «Dividendos» en el menú, a 375 px ocupa una línea más (con el reloj, unos 286 px). Cada pantalla
// que deja margen para que lo enfocado no quede debajo (WCAG 2.4.11) tiene que dejar al menos lo mismo que las demás: 304 px (240 del encabezado más 64 de la barra
// del reloj). Un margen viejo, hecho para el menú de antes, deja filas bajo el encabezado (lo vio el e2e de Datos oficiales: 262,86 contra 286).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = (ruta: string): string => readFileSync(new URL(`../../../src/app/${ruta}`, import.meta.url), "utf8");
const MARGEN_DEL_ENCABEZADO = 304;

describe("margen bajo el encabezado fijo a 375 px", () => {
  it.each(["operar/operar.css", "dividendos/dividendos.css"])("%s deja exactamente el margen común", (ruta) => {
    expect(Number(/scroll-padding-top:\s*(\d+)px/.exec(css(ruta))?.[1])).toBe(MARGEN_DEL_ENCABEZADO);
  });

  it("Datos oficiales, en el celular (≤ 620 px), deja el mismo margen que las demás", () => {
    const celular = css("datos-oficiales/datos-oficiales.css").split("@media (max-width: 620px)")[1] ?? "";
    expect(Number(/scroll-margin-top:\s*(\d+)px/.exec(celular)?.[1])).toBe(MARGEN_DEL_ENCABEZADO);
  });
});

describe("los chips de /dividendos a 375 px", () => {
  it("se parten en varias líneas y nunca pasan del ancho de su tarjeta (el e2e vio uno de 385 px que desbordaba la página)", () => {
    const regla = /\.dividendos \.chip\s*\{([^}]*)\}/.exec(css("dividendos/dividendos.css"))?.[1] ?? "";
    expect(regla).toMatch(/white-space:\s*normal/);
    expect(regla).toMatch(/max-width:\s*100%/);
  });
});
