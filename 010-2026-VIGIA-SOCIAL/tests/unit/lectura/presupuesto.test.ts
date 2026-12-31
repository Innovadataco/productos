import { describe, expect, test } from "vitest";
import { maximoDePrimeraLectura } from "@/lectura/presupuesto";
import { AJUSTES } from "./apoyo/ajustes";

describe("máximo de la primera lectura con tope de USD 5", () => {
  test.each<[string, boolean | undefined, number]>([
    ["dueña de la app", true, 3_200],
    ["no dueña", false, 1_000],
    ["sin constancia", undefined, 1_000],
  ])("%s", (_caso, esDuenoDeLaApp, maximo) => {
    expect(maximoDePrimeraLectura({ id: "7", esDuenoDeLaApp }, AJUSTES)).toBe(maximo);
  });

  test("respeta la tarifa cambiada y redondea hacia abajo", () => {
    expect(maximoDePrimeraLectura({ id: "7" }, AJUSTES, { tarifaPublicacionMicroUsd: 3_000 })).toBe(1_666);
  });

  test("con tope cero no se lee historia", () => {
    expect(maximoDePrimeraLectura({ id: "7" }, { ...AJUSTES, primeraLecturaTopeMicroUsd: 0 })).toBe(0);
  });
});
