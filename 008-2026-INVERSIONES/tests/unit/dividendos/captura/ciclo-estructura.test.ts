// La estructura de la captura (como el refactor de correrCicloIntradia): funciones con nombre de menos de 50 líneas, sin `let` acumuladores ni `continue`.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ruta = new URL("../../../../src/dividendos/captura/ciclo.ts", import.meta.url);
const texto = readFileSync(ruta, "utf8");
const sinComentarios = texto.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

/** El largo de cada función de primer nivel: de su declaración al `}` de la columna 0. */
function largos(fuente: string): Array<[string, number]> {
  const lineas = fuente.split("\n");
  return lineas.flatMap((l, i) => {
    const m = /^(?:export\s+)?(?:async\s+)?function\s+(\w+)/.exec(l);
    if (!m) return [];
    const fin = lineas.findIndex((x, j) => j >= i && /^}/.test(x));
    return [[m[1]!, fin - i + 1] as [string, number]];
  });
}

describe("ciclo.ts (captura de dividendos)", () => {
  it("ninguna función llega a 50 líneas", () => {
    const largas = largos(sinComentarios.split("\n").filter((l) => l.trim() !== "").join("\n")).filter(([, n]) => n >= 50);
    expect(largas).toEqual([]);
    expect(largos(texto).length).toBeGreaterThanOrEqual(6);
  });

  it("sin `let` acumuladores ni `continue`", () => {
    expect(sinComentarios).not.toMatch(/\blet\s/);
    expect(sinComentarios).not.toMatch(/\bcontinue\b/);
  });

  it("el detector muerde lo plantado", () => {
    const largaPlantada = `function x() {\n${"  a();\n".repeat(60)}}`;
    expect(largos(largaPlantada)[0]![1]).toBeGreaterThanOrEqual(50);
  });
});
