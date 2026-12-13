// A11Y-1 (WCAG 1.4.11) y A11Y-3 (3.3.1) · el borde de los campos del simulador y de la hoja y el estilo de un campo rechazado.
// El borde de un campo es un componente de la interfaz: pide 3 : 1 contra lo que lo rodea, en claro y en oscuro. `--line` (1,4 : 1 y 1,2 : 1)
// es de los separadores y no se toca: el campo lleva su propio token, `--campo-borde`. Se calcula el contraste desde los tokens reales de
// tablero.css y se lee el CSS real. Un campo con `aria-invalid` se distingue también SIN color (grosor del borde). Sin datos reales.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { declaraciones } from "../hoja/apoyo-css";

const leer = (ruta: string) => readFileSync(new URL(`../../../../src/app/${ruta}`, import.meta.url), "utf8");
const TABLERO = leer("tablero/tablero.css");
const SIMULADOR = leer("operar/simulador.css");
const HOJA = leer("operar/hoja/hoja.css");

const luminancia = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contraste = (a: string, b: string): number => {
  const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};
const token = (bloque: string, nombre: string): string => new RegExp(`${nombre}:\\s*(#[0-9a-fA-F]{6})`).exec(bloque)?.[1] ?? "";

// Los tres sitios donde tablero.css define la paleta: oscuro (por omisión), claro por el sistema y claro por el botón.
const BLOQUES = {
  oscuro: /:root\s*\{[^}]*\}/.exec(TABLERO)?.[0] ?? "",
  "claro (sistema)": /prefers-color-scheme: light\)\s*\{\s*:root:not\(\[data-theme="dark"\]\)\s*\{[^}]*\}/.exec(TABLERO)?.[0] ?? "",
  "claro (botón)": /:root\[data-theme="light"\]\s*\{[^}]*\}/.exec(TABLERO)?.[0] ?? "",
};

describe("A11Y-1 · el borde de los campos tiene 3 : 1", () => {
  for (const [tema, bloque] of Object.entries(BLOQUES)) {
    it(`${tema}: --campo-borde existe y contrasta al menos 3 : 1 con --panel, --bg y --bg-2`, () => {
      const borde = token(bloque, "--campo-borde");
      expect(borde, "falta el token --campo-borde").not.toBe("");
      for (const fondo of ["--panel", "--bg", "--bg-2"]) expect(contraste(borde, token(bloque, fondo)), `${tema}: contra ${fondo}`).toBeGreaterThanOrEqual(3);
    });
  }

  it("los tokens existentes no cambian (--line sigue igual: es de los separadores)", () => {
    expect(token(BLOQUES.oscuro, "--line")).toBe("#222c42");
    expect(token(BLOQUES["claro (botón)"], "--line")).toBe("#ddd8cd");
  });

  it("los input y select del simulador y el select de la hoja dibujan su borde con --campo-borde, no con --line", () => {
    for (const campo of [".operar .op-sim-form input", ".operar .op-sim-form select"]) expect(declaraciones(SIMULADOR, campo)["border"] ?? "", campo).toContain("var(--campo-borde)");
    expect(declaraciones(HOJA, ".operar .hoja-selector select")["border"]).toContain("var(--campo-borde)");
  });
});

describe("A11Y-3 · un campo rechazado se ve distinto sin depender del color", () => {
  const regla = declaraciones(SIMULADOR, '.operar .op-sim-form [aria-invalid="true"]');
  const grosor = (v: string | undefined) => Number(/(\d+(?:\.\d+)?)px/.exec(v ?? "")?.[1] ?? 0);

  it("[aria-invalid=true] tiene su regla con un borde de al menos 2 px (más grueso que el 1 px normal)", () => {
    expect(grosor(regla["border-width"] ?? regla["border"])).toBeGreaterThanOrEqual(2);
  });

  it("y además de color (--loss), para que el cambio de color no sea lo único", () => {
    expect(`${regla["border-color"] ?? ""} ${regla["border"] ?? ""}`).toContain("var(--loss)");
  });
});
