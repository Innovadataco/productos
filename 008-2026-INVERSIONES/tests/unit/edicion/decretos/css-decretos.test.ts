// decretos.css (D1): TODA regla va dentro de «.edicion .decretos» (el contenedor de la página): ninguna toca las demás pantallas
// del área de edición, que cargan sus propias hojas. Puro.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../../../../src/app/edicion/decretos/decretos.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const selectores = (): string[] =>
  [...css.matchAll(/(?:^|\})\s*([^{}@]+)\{/g)].flatMap((m) => m[1]!.split(",").map((s) => s.trim())).filter((s) => s !== "");

describe("decretos.css", () => {
  it("el recorrido encuentra las reglas (control positivo)", () => {
    expect(selectores().length).toBeGreaterThan(20);
  });

  it("cada selector empieza por «.edicion .decretos»", () => {
    for (const s of selectores()) expect(s, s).toMatch(/^\.edicion \.decretos(\s|$|\[|:)/);
  });
});
