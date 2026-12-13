// Candado de lenguaje de HOJA-R: 008 no recomienda comprar ni vender. Recorre los archivos nuevos de src/operar/hoja que
// escribe esta rebanada (comentarios incluidos) con el detector de /operar, con control positivo. Inventado.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { prohibidasEn } from "../informe/lenguaje";

const ARCHIVOS = ["rangos.ts", "riesgo.ts", "comportamiento.ts", "fila-riesgo.ts"] as const;

describe("lenguaje de la hoja · rangos y riesgo", () => {
  it("el detector muerde", () => {
    expect(prohibidasEn("es buen momento para comprar").length).toBeGreaterThan(0);
  });

  it.each(ARCHIVOS)("%s no dice qué hacer", (nombre) => {
    const texto = readFileSync(join(process.cwd(), "src", "operar", "hoja", nombre), "utf8");
    expect(prohibidasEn(texto)).toEqual([]);
  });
});
