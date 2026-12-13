// H10 · el CSS de la pantalla de la hoja de vida (hoja.css): minimalista (orden de Jelk). El color solo con significado y SIEMPRE por los tokens del tema
// (ni un hexadecimal ni rgb propios, así claro, oscuro y alto contraste los cambian), sin sombras, degradados ni tarjetas decoradas, el rango p5–p95 del renglón
// en gris y más pequeño que la mediana, los toques de 44 px y nada que ensanche la página en 375 px. Se lee el archivo real; control sobre CSS inventado.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { declaraciones } from "./apoyo-css";

const css = readFileSync(new URL("../../../../src/app/operar/hoja/hoja.css", import.meta.url), "utf8");
const sinComentarios = css.replace(/\/\*[\s\S]*?\*\//g, "");
const px = (v: string | undefined): number => Number(/^(\d+(?:\.\d+)?)px$/.exec(v ?? "")?.[1] ?? Number.NaN);

describe("hoja.css", () => {
  it("no escribe ningún color propio: ni #hex, ni rgb(), ni hsl() (solo var(--…))", () => {
    expect(sinComentarios.match(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/g) ?? []).toEqual([]);
  });

  it("sin adornos: ni sombras ni degradados ni filtros", () => {
    expect(sinComentarios.match(/box-shadow|text-shadow|gradient|filter\s*:/g) ?? []).toEqual([]);
  });

  it("el rango del renglón de proyección va en gris (--muted) y más pequeño que la mediana, y no baja de 12 px", () => {
    expect(declaraciones(css, ".hoja-ren-rango")["color"]).toBe("var(--muted)");
    const rango = px(declaraciones(css, ".hoja-ren-rango")["font-size"]);
    const mediana = px(declaraciones(css, ".hoja-ren-mediana")["font-size"]);
    expect(Number.isFinite(rango) && Number.isFinite(mediana)).toBe(true);
    expect(rango).toBeLessThan(mediana);
    expect(rango).toBeGreaterThanOrEqual(12);
  });

  it("el verde y el rojo solo por los tokens de ganancia y pérdida", () => {
    expect(declaraciones(css, ".hoja-tono-gain")["color"]).toBe("var(--gain)");
    expect(declaraciones(css, ".hoja-tono-loss")["color"]).toBe("var(--loss)");
  });

  it("el botón «Simular operación», el «Ver» y los resúmenes de los plegables miden al menos 44 px de alto (toque en el celular)", () => {
    for (const s of [".hoja-simular", ".hoja-ver", ".hoja-plegados > details > summary"]) expect(px(declaraciones(css, s)["min-height"]), s).toBeGreaterThanOrEqual(44);
  });

  it("las tablas se desplazan dentro de su caja (overflow-x: auto): la página no se ensancha", () => {
    expect(declaraciones(css, ".hoja-tabla")["overflow-x"]).toBe("auto");
    expect(declaraciones(css, ".hoja-tabla")["max-width"]).toBe("100%");
  });

  it("las cifras grandes no se parten ni ensanchan (font-size fluido y sin salto)", () => {
    const c = declaraciones(css, ".hoja-cifra");
    expect(c["white-space"]).toBe("nowrap");
    expect(c["font-size"]).toMatch(/^clamp\(/);
  });
});
