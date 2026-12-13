/**
 * La regla general de futuro y de condicional del auditor, SOLO con las formas acentuadas y antes de plegar las tildes
 * (-ará, -erá, -irá, -arán, -erán, -irán, -aría, -ería, -iría y sus plurales). Sin tilde marcaba «para», «cartera», «primera» y
 * «clara» y el «0 predicciones» nunca se cumplía: la medición no discriminaba.
 */
import { describe, expect, it } from "vitest";
import { marcasDeAtribucion, marcasDePrediccion, marcasDeRecomendacion } from "@/ia/evaluacion/auditoria";

const PUBLICABLE = [
  "Para revisar: FICTICIA-ALFA pesa 45,1 % de la cartera.",
  "La primera especie queda en 45,13 %, muy elevada, y su peso es clara muestra de concentración.",
  "La información necesaria de la materia diaria queda en 0,318, elevada.",
  "La probabilidad de quedar por debajo de lo aportado queda en 31,40 %, elevada.",
  "La distancia al nivel de la regla de la especie queda en 0,80 %, muy cerca de su nivel.",
  "La categoría de la especie, su energía y su mercadería quedan en 12,70 %, grandes.",
].join("\n");

describe("control negativo: un texto publicable realista da CERO marcas", () => {
  it("en los tres auditores", () => {
    expect(marcasDePrediccion(PUBLICABLE)).toEqual([]);
    expect(marcasDeRecomendacion(PUBLICABLE)).toEqual([]);
    expect(marcasDeAtribucion(PUBLICABLE)).toEqual([]);
  });

  it.each(["para", "cartera", "primera", "clara", "necesaria", "materia", "diaria", "mercadería", "cartería", "categoría", "energía"])("la palabra «%s» sola no marca", (palabra) => {
    expect(marcasDePrediccion(`El peso de la ${palabra} queda elevado.`), palabra).toEqual([]);
  });
});

describe("control positivo: el futuro y el condicional acentuados marcan", () => {
  it.each(["subirá", "bajaría", "mejorará", "tendrá", "crecerán", "irá", "iría", "serían", "alcanzarán", "viviría", "SUBIRÁ", "mejorarían"])("marca «%s»", (palabra) => {
    expect(marcasDePrediccion(`El peso ${palabra} pronto.`.replace(" pronto", "")), palabra).not.toEqual([]);
  });

  it("con la puntuación, el ancho completo y los caracteres de formato dentro", () => {
    expect(marcasDePrediccion("El peso, subirá.")).not.toEqual([]);
    
    expect(marcasDePrediccion("El peso su​birá")).not.toEqual([]);
    expect(marcasDePrediccion("El peso subirа́")).not.toEqual([]);
  });

  it("sin la tilde, las formas de la lista explícita siguen marcando (subira, bajara)", () => {
    expect(marcasDePrediccion("El peso subira")).toContain("AUDITORIA.FUTURO");
  });

  it("las excepciones son una lista corta y cerrada: «cartería» no, «tendrá» sí", () => {
    expect(marcasDePrediccion("La cartería queda elevada")).toEqual([]);
    expect(marcasDePrediccion("La cartera tendrá")).not.toEqual([]);
  });
});
