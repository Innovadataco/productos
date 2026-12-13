// D-039 · candado: un UmbralSenal solo sale de `umbralDeFila` (construir.ts). Ningún otro archivo fabrica uno con `as`. E2' A4: el barrido es RECURSIVO (un `as UmbralSenal` plantado en una subcarpeta de
// señales lo veía no) y cubre también senales-servidor y guardadas. Con control positivo: el mismo chequeo sobre un texto con el `as` plantado, también en una subcarpeta, lo pone en rojo.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src");
const ALCANCE = ["operar/senales", "operar/senales-servidor", "operar/guardadas"] as const;
const FABRICA = "operar/senales/construir.ts";
const FABRICADO = /\bas\s+(?:never\s+as\s+)?(?:Umbral\w*|unknown\s+as\s+Umbral\w*)/;

/** Los archivos (ruta relativa a src/) cuyo texto fabrica un umbral con `as`, fuera de la fábrica. */
const fabricantes = (archivos: ReadonlyArray<readonly [string, string]>): string[] => archivos.filter(([ruta, texto]) => ruta !== FABRICA && FABRICADO.test(texto)).map(([ruta]) => ruta);

function archivosDe(dir: string, base: string = SRC): ReadonlyArray<readonly [string, string]> {
  const raiz = join(base, dir);
  if (!existsSync(raiz)) return [];
  return (readdirSync(raiz, { recursive: true }) as string[]).filter((f) => f.endsWith(".ts")).map((f): readonly [string, string] => [`${dir}/${f}`, readFileSync(join(raiz, f), "utf8")]);
}

describe("candado · el umbral solo sale de la fila", () => {
  const reales = ALCANCE.flatMap((d) => archivosDe(d));
  it("la zona de señales existe y trae la fábrica; el barrido es recursivo y cubre los consumidores", () => {
    const rutas = reales.map(([r]) => r);
    expect(rutas).toContain(FABRICA);
    expect(rutas.filter((r) => r.startsWith("operar/senales/")).length).toBeGreaterThan(8);
    expect(rutas).toContain("operar/guardadas/fila.ts");
  });
  it("todos los directorios del alcance existen (senales-servidor lo crea el lector de E2')", () => {
    for (const dir of ALCANCE) expect(existsSync(join(SRC, dir)), dir).toBe(true);
  });
  it("ningún archivo fuera de construir.ts hace `as UmbralSenal`", () => {
    expect(fabricantes(reales)).toEqual([]);
  });
  it("CONTROL POSITIVO · un `as UmbralSenal` plantado en otro archivo, también en una subcarpeta o en senales-servidor, lo pone en rojo; en construir.ts no cuenta", () => {
    expect(fabricantes([["operar/senales/dividendo.ts", "const u = { valor: \"3\", unidad: \"%\" } as UmbralSenal;"]])).toEqual(["operar/senales/dividendo.ts"]);
    expect(fabricantes([["operar/senales/puntas.ts", "const u = x as UmbralSenal<\"%\">;"]])).toEqual(["operar/senales/puntas.ts"]);
    expect(fabricantes([["operar/senales/sub/hondo/x.ts", "const u = x as UmbralSenal;"]])).toEqual(["operar/senales/sub/hondo/x.ts"]);
    expect(fabricantes([["operar/senales-servidor/ensamblar.ts", "const u = x as unknown as UmbralDe<\"%\">;"]])).toEqual(["operar/senales-servidor/ensamblar.ts"]);
    expect(fabricantes([["operar/senales/construir.ts", "const u = x as UmbralSenal;"]])).toEqual([]);
  });
  it("CONTROL POSITIVO DEL BARRIDO · un `as UmbralSenal` plantado en un archivo de una subcarpeta (dos niveles) de una zona se encuentra", () => {
    const raiz = mkdtempSync(join(tmpdir(), "umbral-candado-"));
    try {
      mkdirSync(join(raiz, "operar/senales/sub/hondo"), { recursive: true });
      writeFileSync(join(raiz, "operar/senales/sub/hondo/x.ts"), "export const u = y as UmbralSenal;\n");
      expect(fabricantes(archivosDe("operar/senales", raiz))).toEqual(["operar/senales/sub/hondo/x.ts"]);
    } finally {
      rmSync(raiz, { recursive: true, force: true });
    }
  });
});
