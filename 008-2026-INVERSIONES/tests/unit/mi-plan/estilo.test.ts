// «Mi plan» · estilo (revisión de código): los componentes de la pantalla son de menos de 50 líneas; propuesta.ts no muta y
// leer-pedido.ts no reasigna variables (`let`). Textual, con controles positivos.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = new URL("../../../", import.meta.url).pathname;
const leer = (r: string) => readFileSync(join(RAIZ, r), "utf8");

/** Las funciones de nivel superior (`function X` o `export function X` en la columna 0) con su largo en líneas. */
export function largos(fuente: string): { nombre: string; lineas: number }[] {
  const l = fuente.split("\n");
  return l.flatMap((linea, i) => {
    const m = /^(?:export\s+)?(?:async\s+)?function\s+(\w+)/.exec(linea);
    if (!m) return [];
    const fin = l.findIndex((x, j) => j >= i && x === "}");
    return [{ nombre: m[1]!, lineas: fin - i + 1 }];
  });
}
const sinComentarios = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("estilo de «Mi plan»", () => {
  it("el medidor muerde: una función de 60 líneas se ve", () => {
    const f = `export function Larga() {\n${"  x();\n".repeat(58)}}\n`;
    expect(largos(f)).toEqual([{ nombre: "Larga", lineas: 60 }]);
  });
  it("cada función de src/app/mi-plan/*.tsx tiene menos de 50 líneas", () => {
    const dir = join(RAIZ, "src/app/mi-plan");
    const largas = readdirSync(dir).filter((n) => n.endsWith(".tsx")).flatMap((n) => largos(leer(`src/app/mi-plan/${n}`)).filter((f) => f.lineas >= 50).map((f) => `${n}:${f.nombre}:${f.lineas}`));
    expect(largas).toEqual([]);
  });
  it("propuesta.ts no muta (sin push, sin ++ ni objetos de estado que se reasignan) y leer-pedido.ts no usa `let`", () => {
    expect(sinComentarios(leer("src/plan/mi-plan/propuesta.ts"))).not.toMatch(/\.push\(|\+\+|\bpendiente\.\w+\s*=|\bpendiente\.\w+\s*\|\|?=|\blet\b/);
    expect(sinComentarios(leer("src/plan/mi-plan/leer-pedido.ts"))).not.toMatch(/\blet\b/);
  });
});
