// Candado de lenguaje de HOJA-PI: 008 no recomienda comprar ni vender. Recorre los archivos de la proyección y de las
// recomendaciones de la IA (comentarios incluidos) con el detector de /operar, con control positivo. Inventado.
// Los archivos de «Recomendaciones de la IA» llevan el sustantivo «recomendación(es)» porque es el nombre de lo que muestran (el
// título del plegable y el tipo de la fila); el detector lo marca como consejo, así que ahí solo ese sustantivo se deja pasar:
// «le recomendamos», «compre», «venda», «mantenga», etc. siguen mordiendo.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { prohibidasEn } from "../informe/lenguaje";

const SUSTANTIVO = ["recomendacion", "recomendaciones"];
const sinElSustantivo = (texto: string): string[] => prohibidasEn(texto).filter((p) => !SUSTANTIVO.includes(p));

const ESTRICTOS = [
  ["src", "operar", "hoja", "proyeccion.ts"],
  ["src", "app", "operar", "hoja", "ProyeccionHoja.tsx"],
] as const;
const DEL_TEMA = [
  ["src", "operar", "hoja", "recomendaciones.ts"],
  ["src", "app", "operar", "hoja", "RecomendacionesHoja.tsx"],
] as const;

const leer = (partes: readonly string[]): string => readFileSync(join(process.cwd(), ...partes), "utf8");

describe("lenguaje de la hoja · proyección y recomendaciones de la IA", () => {
  it("el detector muerde", () => {
    expect(prohibidasEn("es buen momento para comprar").length).toBeGreaterThan(0);
  });

  it("el sustantivo permitido no deja pasar el consejo: «le recomendamos», «compre» y «mantenga» siguen mordiendo", () => {
    expect(sinElSustantivo("Las recomendaciones de la IA")).toEqual([]);
    expect(sinElSustantivo("Le recomendamos que compre y mantenga")).toEqual(expect.arrayContaining(["le recomendamos", "compre", "mantenga"]));
  });

  it.each(ESTRICTOS.map((a) => [a.join("/"), a] as const))("%s no dice qué hacer (ni siquiera «recomendación»)", (_nombre, partes) => {
    expect(prohibidasEn(leer(partes))).toEqual([]);
  });

  it.each(DEL_TEMA.map((a) => [a.join("/"), a] as const))("%s no dice qué hacer (solo nombra «recomendación», lo que muestra)", (_nombre, partes) => {
    expect(sinElSustantivo(leer(partes))).toEqual([]);
  });
});

// H10-REV MEDIO-4 · los archivos que cablean el plegable a la pantalla no nombran el sustantivo: ni en un identificador de propiedad, ni en un comentario.
// Si alguno lo vuelve a usar, el candado de lenguaje de /operar (que ya no los exime) lo marca; aquí además se exige que la propiedad se llame `iaPrevia`.
describe("la vista de la hoja llama `iaPrevia` a lo que la IA dijo antes", () => {
  const CABLEADO = [["src", "app", "operar", "hoja", "HojaDeVida.tsx"], ["src", "app", "operar", "hoja", "tipos-vista.ts"], ["src", "app", "operar", "hoja", "vista.ts"]] as const;
  it.each(CABLEADO.map((a) => [a.join("/"), a] as const))("%s no dice qué hacer ni nombra el sustantivo (ni siquiera «recomendación»)", (_n, partes) => {
    expect(prohibidasEn(leer(partes))).toEqual([]);
  });
  it("la propiedad de la vista es `iaPrevia`, y la pantalla la usa", () => {
    expect(leer(["src", "app", "operar", "hoja", "tipos-vista.ts"])).toMatch(/readonly iaPrevia:/);
    expect(leer(["src", "app", "operar", "hoja", "vista.ts"])).toMatch(/\biaPrevia:\s*armarIaPrevia\(\)/);
    expect(leer(["src", "app", "operar", "hoja", "HojaDeVida.tsx"])).toMatch(/seccion=\{v\.iaPrevia\}/);
  });
});
