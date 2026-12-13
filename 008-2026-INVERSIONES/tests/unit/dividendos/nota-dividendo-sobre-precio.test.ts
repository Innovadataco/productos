// BORRADO de /analisis: la nota del panel de dividendos que contrastaba el rendimiento sobre el COSTO con el «Dividendo sobre
// precio (12 meses)» de /analisis ahora remite a donde esa cifra vive: la fila de riesgo de la hoja de vida de la acción
// («Dividendo 12 m», en Operar). No nombra una pantalla que ya no existe. Inventado.
import { describe, expect, it } from "vitest";
import * as T from "@/app/dividendos/textos-dividendos";

describe("la nota del dividendo sobre el precio", () => {
  it("remite a la hoja de vida y dice que usa el precio de mercado, no el costo", () => {
    expect(T.NOTA_DIVIDENDO_SOBRE_PRECIO).toBe("En la hoja de vida de cada acción (Operar), «Dividendo 12 m» usa el precio de mercado, no el costo: son medidas distintas.");
  });

  it("ya no existe la nota vieja ni nombra /analisis", () => {
    expect("NOTA_ANALISIS" in T).toBe(false);
    expect(T.NOTA_DIVIDENDO_SOBRE_PRECIO).not.toMatch(/analisis|análisis/i);
  });
});
