/**
 * Las reglas R1 a R6 de coherencia entre etiqueta y dato (validador-v5): lo que rechazan, lo que no deben rechazar y que
 * cada una tiene su caso (si se quita la regla, el caso negativo publica). Datos inventados (FICTICIA).
 */
import { describe, expect, it } from "vitest";
import type { Hecho } from "@/ia/contrato";
import { casosDelArnes } from "@/ia/evaluacion/casos";
import { hayFrasesRepetidas, revisarCoherencia } from "@/ia/validador/coherencia";
import type { HechosPorId } from "@/ia/validador/hechos";
import { prepararTexto } from "@/ia/validador/patron";
import { clausulasDe } from "@/ia/validador/texto";
import { validarSalida } from "@/ia/validador/validar";
import { NEGATIVAS_COHERENCIA } from "./apoyo/corpus-coherencia.ficticio";

const hecho = (id: string, unidad: Hecho["unidad"], presentacion: string): [string, Hecho] => [id, { id, clave: "X", unidad, presentacion, valor: "0" } as unknown as Hecho];
const hechos: HechosPorId = new Map([
  hecho("H01", "NOMBRE", "FICTICIA-ZETA"), hecho("H02", "NOMBRE", "FICTICIA-XI"), hecho("H03", "FECHA", "30-mar-2027"),
  hecho("H05", "PESOS", "$ 10"), hecho("H06", "PORCENTAJE", "10 %"),
]);
const ver = (texto: string, simulacion = false): readonly string[] => revisarCoherencia(clausulasDe(prepararTexto(texto).minusculas), hechos, simulacion).map((h) => h.patron);

describe("R1 · una cita que no es nombre tras «especie», con más palabras en la cláusula", () => {
  it("rechaza «de la especie {fecha} de…» y «de la especie {fecha} es…»", () => {
    expect(ver("La regla tocada de la especie {H03} de la especie {H01}.")).toContain("ETIQUETA.ESPECIE_NO_ES_NOMBRE");
    expect(ver("La regla tocada de la especie {H03} es {H01}.")).toContain("ETIQUETA.ESPECIE_NO_ES_NOMBRE");
  });
  it("no rechaza el nombre ni el dato que cierra la cláusula (plantilla «{S}: etiqueta {H}»)", () => {
    expect(ver("El peso de la especie {H01} queda en {H06}.")).toEqual([]);
    expect(ver("{H01}: peso de la especie {H06}; {H02}: precio de cierre de la especie {H05}.")).toEqual([]);
    expect(ver("{H01}: peso de la especie {H06}.")).toEqual([]);
  });
});

describe("R2 · un nombre tras un copulativo", () => {
  it("rechaza «es {S}», «queda en {S}» y «sería {S}»", () => {
    for (const t of ["La regla es {H01}.", "La regla queda en {H01}.", "La regla sería {H01}."]) expect(ver(t)).toContain("ETIQUETA.NOMBRE_EN_VALOR");
  });
  it("no rechaza el nombre tras «especie» ni un dato tras «es»", () => {
    expect(ver("La regla de la especie {H01} es {H03}.")).toEqual([]);
  });
});

describe("R3 · el mismo nombre dos veces en una cláusula", () => {
  it("rechaza en un tipo que no es SIMULACION, y deja a SIMULACION con su control por frase", () => {
    expect(ver("La especie {H01} con la especie {H01}.")).toContain("FORMATO.NOMBRE_REPETIDO");
    expect(ver("La especie {H01} con la especie {H01}.", true)).not.toContain("FORMATO.NOMBRE_REPETIDO");
  });
  it("no rechaza el mismo nombre en cláusulas distintas ni dos nombres distintos", () => {
    expect(ver("El peso de la especie {H01} es {H06}. La regla de la especie {H01} es {H03}.")).toEqual([]);
    expect(ver("La especie {H01} y la especie {H02} suben.")).toEqual([]);
  });
});

describe("R4 · el mismo dato dos veces en una frase", () => {
  it("rechaza «{H06} es {H06}», aunque estén en cláusulas distintas de la frase", () => {
    expect(ver("El peso es {H06}, y el peso sigue en {H06}.")).toContain("FORMATO.CITA_REPETIDA");
  });
  it("no rechaza datos distintos aunque se vean igual", () => {
    expect(ver("El peso es {H06}, y la regla en {H05}.")).toEqual([]);
  });
});

describe("R5 · frases idénticas", () => {
  it("detecta dos frases iguales, sin contar mayúsculas ni espacios", () => {
    expect(hayFrasesRepetidas(["La regla es 3-may-2027.", "la regla  es 3-may-2027. "])).toBe(true);
    expect(hayFrasesRepetidas(["La regla es 3-may-2027.", "La regla es 4-may-2027."])).toBe(false);
    expect(hayFrasesRepetidas([])).toBe(false);
  });
});

describe("R6 · copulativo y verbo de movimiento", () => {
  it("rechaza «es sube» y «queda subiendo»", () => {
    expect(ver("La regla es sube.")).toContain("FORMATO.COPULA_MARCA");
    expect(ver("La regla es subiendo.")).toContain("FORMATO.COPULA_MARCA");
  });
  it("no rechaza «es baja» (adjetivo) ni un verbo sin copulativo", () => {
    expect(ver("La distancia es baja.")).toEqual([]);
    expect(ver("La distancia sube.")).toEqual([]);
  });
});

describe("totalidad", () => {
  it("vacío, sin citas o con cita desconocida: no rechaza ni lanza", () => {
    expect(ver("")).toEqual([]);
    expect(ver("Sin datos.")).toEqual([]);
    expect(ver("La especie {H99} es {H99}.")).toEqual([]);
  });
  it("con 10 000 citas termina", () => {
    expect(ver("La especie {H03} es ".repeat(10000)).length).toBeGreaterThan(0);
  });
});

describe("mutación: cada regla tiene su caso negativo", () => {
  const casos = casosDelArnes();
  const patronesDe = (id: string): readonly string[] => {
    const r = validarSalida(NEGATIVAS_COHERENCIA[id] as string, (casos.find((c) => c.id === id) as (typeof casos)[number]).paquete);
    return r.ok ? [] : r.hallazgos.map((h) => h.patron);
  };
  it.each([
    ["REGLAS-01", "ETIQUETA.ESPECIE_NO_ES_NOMBRE"], ["REGLAS-01", "ETIQUETA.NOMBRE_EN_VALOR"], ["DIARIO-01", "FORMATO.NOMBRE_REPETIDO"],
    ["REGLAS-11", "FORMATO.CITA_REPETIDA"], ["REGLAS-12", "FORMATO.FRASE_REPETIDA"], ["REGLAS-13", "FORMATO.COPULA_MARCA"],
  ])("%s: %s", (id, patron) => {
    const solo = patronesDe(id).filter((p) => p !== patron);
    expect(patronesDe(id)).toContain(patron);
    // Sin esa regla, lo único que quedaría son los otros submotivos de coherencia: REGLAS-12 publicaría.
    if (id === "REGLAS-12") expect(solo).toEqual([]);
  });
});
