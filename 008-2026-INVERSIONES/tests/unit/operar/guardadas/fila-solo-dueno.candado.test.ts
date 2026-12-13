// D-039 fase 2 · E1 · candado de la fila del dueño (type-design H1, ronda Z). En src/: solo `simular-y-guardar.ts` importa `armarFilaDueno`, y NINGÚN módulo importa `armarFila` (la ancha, de las filas v2 y v3).
// Todo se clasifica SIN comentarios. Control positivo: cada clasificador se prueba con un texto inventado que SÍ viola la regla.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { sinComentarios } from "../../../ayudas/superficie-escritura";

const RAIZ = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = join(RAIZ, "src");
const PERMITIDO = join(SRC, "operar", "guardadas", "simular-y-guardar.ts");

function archivos(carpeta: string): string[] {
  return readdirSync(carpeta).flatMap((nombre) => {
    const ruta = join(carpeta, nombre);
    return statSync(ruta).isDirectory() ? archivos(ruta) : /\.tsx?$/.test(ruta) ? [ruta] : [];
  });
}

const DE_FILA = String.raw`["'][^"']*(?:^|/)fila["']`;
/** Los nombres que `fuente` trae de un módulo `…/fila`: por llaves (con o sin `type`, con o sin alias), re-exportados, `* as ns`, `export *` o `import()` (esos tres cuentan como TODOS: `*`). */
export function importadosDeFila(fuente: string): string[] {
  const limpia = sinComentarios(fuente);
  const nombres: string[] = [];
  for (const m of limpia.matchAll(new RegExp(String.raw`\b(?:import|export)\s*(?:type\s+)?\{([^}]*)\}\s*from\s*${DE_FILA}`, "g"))) {
    for (const parte of (m[1] ?? "").split(",")) {
      const nombre = parte.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]!.trim();
      if (nombre !== "") nombres.push(nombre);
    }
  }
  if (new RegExp(String.raw`\b(?:import|export)\s*(?:type\s+)?\*(?:\s+as\s+\w+)?\s*from\s*${DE_FILA}`).test(limpia)) nombres.push("*");
  if (new RegExp(String.raw`\bimport\s*\(\s*${DE_FILA}\s*\)`).test(limpia)) nombres.push("*");
  if (new RegExp(String.raw`\bimport\s+\w+\s*(?:,\s*\{[^}]*\})?\s*from\s*${DE_FILA}`).test(limpia)) nombres.push("*");
  return nombres;
}
const importa = (fuente: string, nombre: string): boolean => importadosDeFila(fuente).some((n) => n === nombre || n === "*");

describe("el clasificador (control positivo, fuentes inventadas)", () => {
  it("ve la importación por llaves, con type, con alias, re-exportada, por espacio de nombres y dinámica", () => {
    for (const f of [
      `import { armarFila } from "./fila";`,
      `import { armarFilaDueno, armarFila as otra } from "@/operar/guardadas/fila";`,
      `import { type FilaValidada, armarFila } from "./fila";`,
      `export { armarFila } from "./fila";`,
      `import * as f from "./fila";`,
      `export * from "./fila";`,
      `const m = await import("./fila");`,
    ]) expect(importa(f, "armarFila"), f).toBe(true);
    expect(importa(`import { armarFilaDueno } from "./fila";`, "armarFilaDueno")).toBe(true);
  });
  it("no se confunde con otro nombre, otro módulo ni un comentario", () => {
    expect(importa(`import { armarFilaDueno, type FilaValidada } from "./fila";`, "armarFila")).toBe(false);
    expect(importa(`import { armarFila } from "./fila-otra";`, "armarFila")).toBe(false);
    expect(importa(`// import { armarFila } from "./fila";\n/* import { armarFila } from "./fila"; */`, "armarFila")).toBe(false);
  });
});

describe("la fila del dueño solo se arma por `armarFilaDueno`", () => {
  const fuentes = archivos(SRC);
  it("el recorrido lee el árbol real (control positivo del recorrido)", () => {
    expect(existsSync(PERMITIDO)).toBe(true);
    expect(fuentes.length).toBeGreaterThan(300);
    expect(importa(readFileSync(PERMITIDO, "utf8"), "armarFilaDueno")).toBe(true);
  });
  it("solo simular-y-guardar.ts importa `armarFilaDueno`", () => {
    const quienes = fuentes.filter((r) => importa(readFileSync(r, "utf8"), "armarFilaDueno")).map((r) => relative(RAIZ, r));
    expect(quienes).toEqual([relative(RAIZ, PERMITIDO)]);
  });
  it("ningún módulo de src importa `armarFila` (la ancha)", () => {
    const quienes = fuentes.filter((r) => importa(readFileSync(r, "utf8"), "armarFila")).map((r) => relative(RAIZ, r));
    expect(quienes).toEqual([]);
  });
});
