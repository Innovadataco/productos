// H10-REV ALTO-1 · candado de CSS: el resumen de un plegado (`<summary>`) conserva su marcador nativo (el triángulo que dice «se abre»). `display: flex`,
// `grid`, `block`, `inline-*` o `contents` en un `summary` lo quitan (solo `list-item` lo deja), y `list-style: none` o esconder `::marker` y
// `::-webkit-details-marker` también. Recorre los CSS de la hoja, con control positivo y negativo sobre CSS inventado. Inventado.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { reglasDe } from "./apoyo-css";

const CSS = ["hoja.css", "plegables-hoja.css", "grafica-hoja.css"] as const;
const leer = (n: string): string => readFileSync(new URL(`../../../../src/app/operar/hoja/${n}`, import.meta.url), "utf8");

/** ¿El selector termina en `summary` (con o sin pseudoclase o pseudoelemento)? */
const esDeSummary = (s: string): boolean => /(^|[\s>+~])summary(::?[\w-]+(\([^)]*\))?)*$/.test(s);
const esDelMarcador = (s: string): boolean => /(::marker|::-webkit-details-marker)$/.test(s);

/** Lo que una hoja de estilos le hace al marcador de un `summary`; vacío si lo deja en paz. */
export function violacionesDelMarcador(css: string): string[] {
  return reglasDe(css).flatMap(({ selectores, declaraciones: d }) => {
    const salida: string[] = [];
    const display = d["display"]?.toLowerCase();
    const listStyle = `${d["list-style"] ?? ""} ${d["list-style-type"] ?? ""}`.toLowerCase();
    for (const s of selectores) {
      if (esDelMarcador(s) && (display === "none" || /\bnone\b/.test(listStyle) || d["content"] === "none")) salida.push(`${s}: esconde el marcador`);
      if (!esDeSummary(s) || esDelMarcador(s)) continue;
      if (display !== undefined && display !== "list-item") salida.push(`${s}: display: ${display} quita el triángulo (use list-item)`);
      if (/\bnone\b/.test(listStyle)) salida.push(`${s}: list-style: none quita el triángulo`);
    }
    return salida;
  });
}

describe("controles positivos y negativos", () => {
  it("un summary con display flex, grid, block, inline-flex o contents se detecta", () => {
    for (const v of ["flex", "inline-flex", "grid", "block", "inline-block", "contents"]) {
      expect(violacionesDelMarcador(`.a > details > summary { display: ${v}; gap: 4px }`), v).toHaveLength(1);
    }
  });
  it("list-style none en un summary y esconder el marcador se detectan", () => {
    expect(violacionesDelMarcador("details summary { list-style: none }")).toHaveLength(1);
    expect(violacionesDelMarcador("summary { list-style-type: none }")).toHaveLength(1);
    expect(violacionesDelMarcador("summary::-webkit-details-marker { display: none }")).toHaveLength(1);
    expect(violacionesDelMarcador("summary::marker { content: none }")).toHaveLength(1);
  });
  it("list-item, un summary sin display, otro selector con flex, y una pseudoclase sin display, pasan", () => {
    expect(violacionesDelMarcador(".a summary { display: list-item; padding: 4px }")).toEqual([]);
    expect(violacionesDelMarcador(".a summary { cursor: pointer }")).toEqual([]);
    expect(violacionesDelMarcador(".a summary > span { display: flex }")).toEqual([]);
    expect(violacionesDelMarcador(".a summary:focus-visible { outline: 2px solid red }")).toEqual([]);
    expect(violacionesDelMarcador(".a summary:focus-visible, .b { display: flex }")).toHaveLength(1);
  });
});

describe("los CSS de la hoja", () => {
  it.each(CSS)("%s no le quita el marcador a ningún summary", (nombre) => {
    expect(violacionesDelMarcador(leer(nombre))).toEqual([]);
  });

  it("los seis plegados de la hoja sí fijan `display: list-item` en su resumen", () => {
    const fija = reglasDe(leer("hoja.css")).some((r) => r.selectores.includes(".hoja-plegados > details > summary") && r.declaraciones["display"] === "list-item");
    expect(fija).toBe(true);
  });
});
