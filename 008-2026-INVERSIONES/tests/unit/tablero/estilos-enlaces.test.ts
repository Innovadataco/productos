/**
 * Estilos de los enlaces del tablero (react-reviewer ALTO: contraste): los enlaces de las notas y de «Lo que todavía no está»
 * (entre ellos la línea de la conciliación, que lleva al detalle en /datos-oficiales) van en tablero.css con el color de la marca,
 * no con el del navegador. (Antes vivía con las pruebas de /conciliacion.css, retirada.)
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const leer = (ruta: string) => readFileSync(new URL(`../../../src/app/${ruta}`, import.meta.url), "utf8");
/** Los selectores de cada regla, sin comentarios ni @media. */
const selectores = (css: string): string[] =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap((m) => m[1]!.split(",").map((s) => s.trim())).filter((s) => s !== "" && !s.startsWith("@"));

describe("tablero.css", () => {
  it("los enlaces de las notas y de «Lo que todavía no está» tienen el color de la marca, no el del navegador", () => {
    const lista = selectores(leer("tablero/tablero.css"));
    expect(lista).toEqual(expect.arrayContaining([".nota a", ".falta a"]));
  });
});
