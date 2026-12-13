// Candado de lenguaje del riesgo en el tablero (BORRADO de /analisis): 008 no recomienda comprar ni vender. Recorre TODO el texto
// de src/app/tablero/riesgo/** (comentarios incluidos) y la sección pintada con un análisis que dispara todas las observaciones,
// con el detector de /operar (tests/unit/operar/informe/lenguaje.ts, `prohibidasEn`). Con controles positivos: si el detector
// deja de morder, o un archivo plantado en la zona no se detecta, esto se pone rojo. Inventado.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { observaciones } from "@/analisis/observaciones";
import { Riesgo } from "@/app/tablero/riesgo/Riesgo";
import { aVistaRiesgo } from "@/app/tablero/riesgo/vista";
import { analisisConTodo, HOY } from "../../analisis/fixtures/analisis.ficticio";
import { dia } from "../../analisis/fixtures/portafolio.ficticio";
import { prohibidasEn } from "../../operar/informe/lenguaje";

const ZONA = join(process.cwd(), "src", "app", "tablero", "riesgo");

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const ruta = join(dir, n);
    return statSync(ruta).isDirectory() ? archivos(ruta) : /\.(ts|tsx|css)$/.test(n) ? [ruta] : [];
  });
}
const hallazgos = (arbol: ReadonlyMap<string, string>): string[] => [...arbol].flatMap(([ruta, t]) => prohibidasEn(t).map((p) => `${ruta}: ${p}`));
const leerZona = (): Map<string, string> => new Map(archivos(ZONA).map((r) => [r, readFileSync(r, "utf8")]));

function pintada(): string {
  const { a, reglas } = analisisConTodo();
  const nombres = new Map(["FICTICIA-A", "FICTICIA-B", "FICTICIA-C", "FICTICIA-D"].map((id, k) => [id, `FICT${k}`]));
  return renderToStaticMarkup(createElement(Riesgo, { riesgo: aVistaRiesgo({ analisis: a, observaciones: observaciones(a, { reglas }, dia(HOY)), nombres }) }));
}

describe("el detector muerde (controles positivos)", () => {
  it.each(["le conviene revisar", "Compre ya", "es buen momento", "le recomendamos", "una oportunidad", "debería reducir"])("«%s»", (t) => {
    expect(prohibidasEn(t).length).toBeGreaterThan(0);
  });

  it("un archivo plantado en una copia de la zona la pone en rojo", () => {
    const copia = new Map([...leerZona(), ["plantado.ts", "// es hora de vender\n"]]);
    expect(hallazgos(copia)).toEqual(["plantado.ts: es hora de"]);
  });
});

describe("la zona y la sección", () => {
  it("recorre la zona entera (no un directorio vacío)", () => {
    expect([...leerZona().keys()].map((r) => r.slice(ZONA.length + 1)).sort()).toEqual(expect.arrayContaining(["Riesgo.tsx", "datos.ts", "textos.ts", "vista.ts"]));
  });

  it("ningún archivo de src/app/tablero/riesgo da consejo ni juicio", () => {
    expect(hallazgos(leerZona())).toEqual([]);
  });

  it("la sección pintada con todos los puntos para revisar tampoco", () => {
    const html = pintada();
    expect(html).toContain("umbral:");
    expect(prohibidasEn(html.replace(/<[^>]+>/g, " "))).toEqual([]);
  });

  it("las listas no usan el nombre ni el lugar en la lista como clave: usan el id de la vista o el texto con su número si se repite (conLlave)", () => {
    const fuente = readFileSync(join(ZONA, "Riesgo.tsx"), "utf8");
    expect(fuente).not.toMatch(/key=\{(?:[a-z]\.)?nombre\}|key=\{x\}|key=\{t\}|key=\{l\}|key=\{k\}|key=\{i\}/);
  });

  it("todo es del servidor o puro: sin «use client» ni HTML crudo", () => {
    for (const [ruta, fuente] of leerZona()) {
      expect(fuente, ruta).not.toMatch(/["']use client["']/);
      expect(fuente, ruta).not.toContain("dangerouslySetInnerHTML");
    }
  });
});
