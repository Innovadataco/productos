// Ninguna función del reloj pasa de 50 líneas (regla de estilo de ECC) y la sincronía vive en su hook.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { SRC } from "../analisis/candados";

const MAX_LINEAS = 50;
const ARCHIVOS = ["app/_comun/reloj-bolsa/RelojBolsa.tsx", "app/_comun/reloj-bolsa/useRelojServidor.ts", "app/_comun/reloj-bolsa/datos-reloj.ts"];

function largas(ruta: string): string[] {
  const texto = readFileSync(join(SRC, ruta), "utf8");
  const fuente = ts.createSourceFile(ruta, texto, ts.ScriptTarget.ES2022, true, ruta.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const halladas: string[] = [];
  const visitar = (n: ts.Node): void => {
    if (ts.isFunctionLike(n) && "body" in n && n.body) {
      const a = fuente.getLineAndCharacterOfPosition(n.getStart()).line;
      const b = fuente.getLineAndCharacterOfPosition(n.getEnd()).line;
      if (b - a + 1 > MAX_LINEAS) halladas.push(`${ruta}:${a + 1} (${b - a + 1} líneas)`);
    }
    ts.forEachChild(n, visitar);
  };
  visitar(fuente);
  return halladas;
}

describe("funciones del reloj", () => {
  it("la sincronía, los temporizadores y la limpieza están en useRelojServidor", () => {
    expect(existsSync(join(SRC, ARCHIVOS[1]!))).toBe(true);
    expect(readFileSync(join(SRC, ARCHIVOS[0]!), "utf8")).toContain("useRelojServidor");
  });

  it.each(ARCHIVOS)("%s no tiene funciones de más de 50 líneas", (ruta) => {
    expect(existsSync(join(SRC, ruta))).toBe(true);
    expect(largas(ruta)).toEqual([]);
  });
});
