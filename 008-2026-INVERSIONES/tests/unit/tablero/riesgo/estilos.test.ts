/**
 * Estilos de «Riesgo y puntos para revisar» en el tablero (BORRADO de /analisis): cada regla va dentro de `.riesgo` (la hoja se
 * carga con otras rutas), ningún color fijo (claro y oscuro salen de los tokens de tablero.css) y el resumen del plegable mide
 * al menos 44 px para el dedo.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(fileURLToPath(new URL("../../../../src/app/tablero/riesgo/riesgo.css", import.meta.url)), "utf8");
const sinComentarios = css.replace(/\/\*[\s\S]*?\*\//g, "");
const selectores = sinComentarios.replace(/@media[^{]*\{/g, "").split("}").map((b) => b.split("{")[0]!.trim()).filter(Boolean);

describe("riesgo.css", () => {
  it("lee las reglas (si no, no probaría nada)", () => {
    expect(selectores.length).toBeGreaterThan(8);
  });

  it("toda regla va dentro de .riesgo", () => {
    for (const sel of selectores) for (const parte of sel.split(/,(?![^(]*\))/)) expect(parte.trim(), parte).toMatch(/^\.riesgo\b/);
  });

  it("sin colores fijos: todo por los tokens", () => {
    expect(sinComentarios.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g) ?? []).toEqual([]);
    expect(sinComentarios).toMatch(/var\(--gold\)/);
  });

  it("el resumen del plegable mide al menos 44 px y la matriz no desborda la página (se desplaza en su caja)", () => {
    expect(sinComentarios).toMatch(/\.riesgo > summary\s*\{[^}]*min-height:\s*44px/);
    expect(sinComentarios).toMatch(/\.riesgo table\.riesgo-matriz\s*\{[^}]*min-width:\s*\d+px/);
  });
});
