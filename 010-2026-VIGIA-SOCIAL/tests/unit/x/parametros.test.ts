import { describe, expect, test } from "vitest";
import { ErrorXConfiguracion } from "@/x/errores";
import { AJUSTES_X, resolverAjustes, type AjustesX } from "@/x/parametros";

describe("ajustes de X", () => {
  test("las omisiones documentadas", () => {
    expect(AJUSTES_X).toEqual({
      plazoMs: 15_000,
      intentos: 3,
      esperaBaseMs: 1_000,
      esperaMaximaMs: 60_000,
      respuestaMaximaBytes: 10 * 1024 * 1024,
      paginasPorLectura: 5,
      tarifaPublicacionMicroUsd: 5_000,
      tarifaUsuarioMicroUsd: 10_000,
      tarifaPropiaMicroUsd: 1_000,
      nombres: "tweet",
    });
    expect(Object.isFrozen(AJUSTES_X)).toBe(true);
  });

  test("lo dado manda sobre la omisión, sin mutar la entrada", () => {
    const parciales = Object.freeze({ intentos: 1, nombres: "post" as const, plazoMs: undefined });
    const ajustes = resolverAjustes(parciales);
    expect(ajustes).toEqual({ ...AJUSTES_X, intentos: 1, nombres: "post" });
    expect(Object.isFrozen(ajustes)).toBe(true);
  });

  test("sin nada dado, quedan las omisiones", () => {
    expect(resolverAjustes()).toEqual(AJUSTES_X);
  });

  test.each<[Partial<Record<keyof AjustesX, unknown>>]>([
    [{ intentos: 0 }],
    [{ plazoMs: -1 }],
    [{ plazoMs: 2 ** 31 }],
    [{ esperaMaximaMs: Number.NaN }],
    [{ respuestaMaximaBytes: 1.5 }],
    [{ tarifaPublicacionMicroUsd: "5000" }],
    [{ paginasPorLectura: Number.POSITIVE_INFINITY }],
    [{ tarifaUsuarioMicroUsd: -10_000 }],
    [{ tarifaUsuarioMicroUsd: 0.5 }],
    [{ tarifaPropiaMicroUsd: -1 }],
    [{ tarifaPropiaMicroUsd: 1.5 }],
    [{ tarifaPropiaMicroUsd: Number.NaN }],
    [{ nombres: "otro" }],
  ])("rechaza un valor que no vale: %j", (parciales) => {
    expect(() => resolverAjustes(parciales as Partial<AjustesX>)).toThrow(ErrorXConfiguracion);
  });
});
