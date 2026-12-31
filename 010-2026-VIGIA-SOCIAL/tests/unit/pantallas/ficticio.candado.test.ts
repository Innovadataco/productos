/**
 * Candado de los datos inventados: nada fuera de src/app/vitrina/ importa la vitrina ni un `.ficticio`. Las páginas de
 * la vitrina no llegan a producción (next.config.ts); sus módulos sí llegarían si algo de fuera los importara.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, posix, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, test } from "vitest";

const RAIZ = fileURLToPath(new URL("../../..", import.meta.url));
const VITRINA = "src/app/vitrina";

interface Fuente {
  readonly ruta: string;
  readonly texto: string;
}

function destino(ruta: string, modulo: string): string {
  if (modulo.startsWith("@/")) return posix.join("src", modulo.slice(2));
  return modulo.startsWith(".") ? posix.join(posix.dirname(ruta), modulo) : modulo;
}

const prohibido = (modulo: string) =>
  modulo === VITRINA || modulo.startsWith(`${VITRINA}/`) || /\.ficticio(?:\.[cm]?[jt]sx?)?$/.test(modulo);

function problemas(fuentes: readonly Fuente[]): string[] {
  if (fuentes.length === 0) return ["no hay archivos que revisar"];
  return fuentes
    .filter(({ ruta }) => !ruta.startsWith(`${VITRINA}/`))
    .flatMap(({ ruta, texto }) =>
      ts
        .preProcessFile(texto, true, true)
        .importedFiles.filter(({ fileName }) => prohibido(destino(ruta, fileName)))
        .map(({ fileName }) => `${ruta}: importa datos inventados (${fileName})`),
    );
}

function fuentes(): Fuente[] {
  return readdirSync(join(RAIZ, "src"), { recursive: true, withFileTypes: true })
    .filter((entrada) => entrada.isFile() && /\.[cm]?[jt]sx?$/.test(entrada.name))
    .map((entrada) => join(entrada.parentPath, entrada.name))
    .map((ruta) => ({ ruta: relative(RAIZ, ruta), texto: readFileSync(ruta, "utf8") }));
}

describe("candado de la vitrina", () => {
  test("nada fuera de la vitrina importa la vitrina ni un .ficticio", () => {
    const todas = fuentes();

    expect(todas.map((f) => f.ruta)).toEqual(expect.arrayContaining(["src/pantallas/entrada/useEntrada.ts"]));
    expect(problemas(todas)).toEqual([]);
  });

  test("falla si no encuentra ningún archivo", () => {
    expect(problemas([])).toEqual(["no hay archivos que revisar"]);
  });

  test.each([
    'import { crearDoble } from "@/app/vitrina/entrada/servicio.ficticio";',
    'import { x } from "../../app/vitrina/entrada/VitrinaEntrada";',
    'export * from "../../app/vitrina/escenario";',
    'const m = await import("@/app/vitrina/entrada/servicio.ficticio");',
    'const m = require("./datos.ficticio");',
    'import type { X } from "./datos.ficticio.ts";',
  ])("ve la violación: %s", (texto) => {
    expect(problemas([{ ruta: "src/conexion/entrada/x.ts", texto }])).toHaveLength(1);
  });

  test("la vitrina sí puede, y lo demás pasa", () => {
    const texto = 'import { a } from "./escenarios.ficticio";';

    expect(problemas([{ ruta: `${VITRINA}/entrada/x.ts`, texto }])).toEqual([]);
    expect(problemas([{ ruta: "src/conexion/x.ts", texto: 'import { b } from "@/pantallas/entrada/puertos";' }])).toEqual([]);
  });
});
