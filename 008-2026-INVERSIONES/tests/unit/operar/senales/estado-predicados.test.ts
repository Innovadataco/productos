// E3' T3 · los consumidores reconocen AVISO y «con umbral» importando de tipos.ts, nunca con el literal. Los 4 estados, en los dos predicados. Rojo primero.
import { describe, expect, it } from "vitest";
import { esEstadoAviso, esEstadoConUmbral, type EstadoSenal } from "@/operar/senales/tipos";

const ESTADOS: readonly EstadoSenal[] = ["AVISO", "SIN_AVISO", "INFORMATIVA", "SIN_DATO"];

describe("esEstadoAviso", () => {
  it.each([["AVISO", true], ["SIN_AVISO", false], ["INFORMATIVA", false], ["SIN_DATO", false]] as const)("%s -> %s", (estado, esperado) => {
    expect(esEstadoAviso(estado)).toBe(esperado);
  });
});

describe("esEstadoConUmbral", () => {
  it.each([["AVISO", true], ["SIN_AVISO", true], ["INFORMATIVA", false], ["SIN_DATO", false]] as const)("%s -> %s", (estado, esperado) => {
    expect(esEstadoConUmbral(estado)).toBe(esperado);
  });
});

describe("los predicados cubren los 4 estados", () => {
  it("solo AVISO es aviso, y solo AVISO y SIN_AVISO traen umbral", () => {
    expect(ESTADOS.filter(esEstadoAviso)).toEqual(["AVISO"]);
    expect(ESTADOS.filter(esEstadoConUmbral)).toEqual(["AVISO", "SIN_AVISO"]);
  });
});
