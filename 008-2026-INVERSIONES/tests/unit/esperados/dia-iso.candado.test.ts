// INV-SPEC-18 · F3c (ROJO) · B3 (code-review F3): `diaIso` (AAAA-MM-DD de una fecha de negocio) ya existe en src/precios/horario.ts; src/esperados/trm.ts la duplicaba. Candado: ningún
// archivo de src/esperados define su propia `diaIso` y trm.ts la toma de horario. Con control positivo: el mismo detector SÍ ve la definición de horario.ts y una inventada.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { diaIso as deHorario } from "@/precios/horario";
import { archivosDe, SRC, sinComentarios } from "./apoyo-imports";

/** ¿El texto define `diaIso` (function, const, let o var)? Sin comentarios. */
const defineDiaIso = (fuente: string): boolean => /\b(?:function|const|let|var)\s+diaIso\b/.test(sinComentarios(fuente));
/** `import { diaIso } from "../precios/horario"` o `export { diaIso } from "../precios/horario"`. */
const importaDeHorario = (fuente: string): boolean => /(?:import|export)\s*\{[^}]*\bdiaIso\b[^}]*\}\s*from\s*["'](?:\.\.\/precios\/horario|@\/precios\/horario)["']/.test(sinComentarios(fuente));

describe("diaIso vive en un solo sitio (src/precios/horario.ts)", () => {
  it("ningún archivo de src/esperados define su propia diaIso", () => {
    const duplicadas = archivosDe(join(SRC, "esperados")).filter((f) => defineDiaIso(readFileSync(f, "utf8")));
    expect(duplicadas.map((f) => f.slice(SRC.length))).toEqual([]);
  });

  it("src/esperados/trm.ts usa la de src/precios/horario.ts (la importa)", () => {
    expect(importaDeHorario(readFileSync(join(SRC, "esperados", "trm.ts"), "utf8"))).toBe(true);
  });

  it("CONTROL (verde): el detector ve la definición de horario.ts, una function y una const inventadas, y no ve un comentario ni un uso", () => {
    expect(defineDiaIso(readFileSync(join(SRC, "precios", "horario.ts"), "utf8"))).toBe(true);
    expect(defineDiaIso("export function diaIso(f: Date) { return ''; }")).toBe(true);
    expect(defineDiaIso("const diaIso = (f: Date) => '';")).toBe(true);
    expect(defineDiaIso("// function diaIso(f)\nconst x = diaIso(new Date());")).toBe(false);
    expect(importaDeHorario('import { diaIso } from "../precios/horario";')).toBe(true);
    expect(importaDeHorario('export { diaIso } from "../precios/horario";')).toBe(true);
    expect(importaDeHorario('import { diaIso } from "./trm";')).toBe(false);
  });

  it("CONTROL (verde): la de horario es AAAA-MM-DD de una fecha a medianoche UTC (lo que trm.ts hacía)", () => {
    expect(deHorario(new Date("2028-03-17T00:00:00Z"))).toBe("2028-03-17");
  });
});
