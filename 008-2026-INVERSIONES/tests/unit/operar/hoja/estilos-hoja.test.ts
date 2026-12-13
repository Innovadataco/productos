// HOJA-SEC BAJO · el CSS de los plegables de la hoja: el rango p5–p95 va en gris y MÁS PEQUEÑO que la mediana (la cifra grande), y el
// rótulo para el lector de pantalla está oculto a la vista pero no quitado del árbol (display:none lo escondería también del lector).
// Se lee el archivo real; con control positivo y negativo sobre CSS inventado.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../../../../src/app/operar/hoja/plegables-hoja.css", import.meta.url), "utf8");

/** Las declaraciones de TODAS las reglas cuyo selector (de una lista separada por comas) es exactamente `selector`. */
export function declaraciones(fuente: string, selector: string): Record<string, string> {
  const sinComentarios = fuente.replace(/\/\*[\s\S]*?\*\//g, "");
  const salida: Record<string, string> = {};
  for (const m of sinComentarios.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!m[1]!.split(",").map((x) => x.trim()).includes(selector)) continue;
    for (const d of m[2]!.split(";")) {
      const i = d.indexOf(":");
      if (i > 0) salida[d.slice(0, i).trim()] = d.slice(i + 1).trim();
    }
  }
  return salida;
}
const px = (v: string | undefined): number => Number(/^(\d+(?:\.\d+)?)px$/.exec(v ?? "")?.[1] ?? Number.NaN);

describe("el lector de CSS de la prueba", () => {
  const muestra = "/* c */ .a, .b { color: red; font-size: 10px; }\n.c { color: blue }\n.b { margin: 0 }";
  it("lee una regla de una lista de selectores y junta las reglas del mismo selector", () => {
    expect(declaraciones(muestra, ".b")).toEqual({ color: "red", "font-size": "10px", margin: "0" });
    expect(declaraciones(muestra, ".c")).toEqual({ color: "blue" });
    expect(declaraciones(muestra, ".z")).toEqual({});
  });
});

describe("plegables-hoja.css", () => {
  it("el rango va en gris (el color apagado del tema), no en el color del texto ni en verde o rojo", () => {
    expect(declaraciones(css, ".hoja-rango")["color"]).toBe("var(--muted)");
  });

  it("el rango es más pequeño que la mediana, y no baja de 12 px", () => {
    const rango = px(declaraciones(css, ".hoja-rango")["font-size"]);
    const mediana = px(declaraciones(css, ".hoja-mediana")["font-size"]);
    expect(Number.isFinite(rango) && Number.isFinite(mediana)).toBe(true);
    expect(rango).toBeLessThan(mediana);
    expect(rango).toBeGreaterThanOrEqual(12);
  });

  it("la mediana es la cifra grande: más que el texto base de 15 px y en negrita", () => {
    const d = declaraciones(css, ".hoja-mediana");
    expect(px(d["font-size"])).toBeGreaterThan(15);
    expect(Number(d["font-weight"])).toBeGreaterThanOrEqual(600);
  });

  it("el rótulo del lector de pantalla se oculta a la vista sin quitarlo del árbol (ni display:none ni visibility:hidden)", () => {
    const d = declaraciones(css, ".hoja-solo-lector");
    expect(d["position"]).toBe("absolute");
    expect([d["width"], d["height"], d["overflow"]]).toEqual(["1px", "1px", "hidden"]);
    expect(d["clip-path"] ?? d["clip"]).toBeDefined();
    expect(Object.values(d).join(" ")).not.toMatch(/display:\s*none|visibility:\s*hidden|none\b/);
  });
});
