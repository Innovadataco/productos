// R6 · candado de lenguaje del resultado práctico: ni consejo ni juicio (`prohibidasEn`) en lo que se pinta (una matriz de casos),
// ni en el fuente de src/operar/practico/** y src/app/operar/practico/** (comentarios incluidos). Con control positivo: un texto o un
// archivo plantado con «le conviene» lo pone en rojo. Y ni las palabras de la línea que no se cruza: va a, suba, baje, peor, mejor. Datos inventados.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { aVistaPractica } from "@/app/operar/practico/vista";
import { prohibidasEn } from "../informe/lenguaje";
import { esHallazgoDeLinea, LINEA } from "./apoyo/linea";
import { matriz } from "./apoyo/matriz";
import { textos } from "./apoyo/hojas";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "src");
const ZONA = ["operar/practico", "app/operar/practico"].map((d) => join(SRC, d));
/** Los .ts y .tsx sueltos de la pantalla (no recursivo: sus subcarpetas tienen su propio candado). */
const PANTALLA = join(SRC, "app", "operar");
const sueltos = (dir: string): string[] => readdirSync(dir).filter((n) => /\.(ts|tsx)$/.test(n)).map((n) => join(dir, n));
const archivos = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? archivos(join(dir, n)) : /\.(ts|tsx)$/.test(n) ? [join(dir, n)] : []));

describe("lenguaje del resultado práctico", () => {
  it("la matriz de casos no tiene consejo ni juicio en nada de lo que se pinta (con control positivo)", () => {
    const casos = matriz();
    expect(casos.length).toBeGreaterThan(40);
    const todo = casos.flatMap((e) => textos(aVistaPractica(e)));
    expect(todo.length).toBeGreaterThan(1500);
    expect(todo.flatMap(prohibidasEn)).toEqual([]);
    expect(todo.filter(esHallazgoDeLinea)).toEqual([]);
    // Control positivo: el detector y la lista de la línea sí muerden.
    expect(prohibidasEn("Le conviene vender esta especie")).not.toEqual([]);
    expect(LINEA.test("el precio va a bajar")).toBe(true);
    expect(LINEA.test("conviene que suba")).toBe(true);
  });

  it("el fuente de la zona no aconseja, ni en el código ni en los comentarios", () => {
    const rutas = [...ZONA.flatMap(archivos), ...sueltos(PANTALLA)];
    expect(rutas.length).toBeGreaterThan(15);
    for (const n of ["ResultadoPractico.tsx", "DetalleSimulacion.tsx", "textos-simulador.ts", "Simulador.tsx"]) expect(rutas.some((r) => r.endsWith(`/${n}`)), n).toBe(true);
    const hallazgos = rutas.flatMap((r) => [...prohibidasEn(readFileSync(r, "utf8")).map((p) => `${r}: ${p}`)]);
    expect(hallazgos).toEqual([]);
    // Control positivo: el mismo recorrido, con un texto plantado, lo ve.
    expect(prohibidasEn("// Hoy le conviene vender")).not.toEqual([]);
  });
});
