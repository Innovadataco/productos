import { describe, expect, test } from "vitest";
import { tarifaDe } from "@/x/contador";
import { resolverAjustes } from "@/x/parametros";
import type { RutaLectura } from "@/x/transporte";

const AJUSTES = resolverAjustes();
const DUENO = { id: "123", esDuenoDeLaApp: true };
const ALTA = { publicacion: 5_000, usuario: 10_000 };

describe("tarifaDe", () => {
  test.each<RutaLectura>(["/2/users/123/tweets", "/2/users/123/mentions"])(
    "el dueño de la app leyendo lo suyo paga la tarifa propia: %s",
    (ruta) => {
      expect(tarifaDe(ruta, DUENO, AJUSTES)).toEqual({ publicacion: 1_000, usuario: 10_000 });
    },
  );

  test.each<RutaLectura>([
    "/2/users/999/tweets",
    "/2/users/999/mentions",
    "/2/users/1234/tweets",
    "/2/users/123",
    "/2/users/me",
    "/2/tweets/search/recent",
    "/2/tweets/search/all",
  ])("el dueño fuera de sus publicaciones y menciones paga la alta: %s", (ruta) => {
    expect(tarifaDe(ruta, DUENO, AJUSTES)).toEqual(ALTA);
  });

  test.each([
    [undefined],
    [{ id: "123", esDuenoDeLaApp: false }],
    [{ id: "123" } as unknown as typeof DUENO],
    [{ id: "123", esDuenoDeLaApp: "si" } as unknown as typeof DUENO],
  ])("si no consta que es el dueño, paga la alta: %j", (cuenta) => {
    expect(tarifaDe("/2/users/123/tweets", cuenta, AJUSTES)).toEqual(ALTA);
  });

  test("las tarifas salen de los ajustes", () => {
    const ajustes = resolverAjustes({ tarifaPropiaMicroUsd: 2, tarifaPublicacionMicroUsd: 3, tarifaUsuarioMicroUsd: 4 });
    expect(tarifaDe("/2/users/123/tweets", DUENO, ajustes)).toEqual({ publicacion: 2, usuario: 4 });
    expect(tarifaDe("/2/users/me", DUENO, ajustes)).toEqual({ publicacion: 3, usuario: 4 });
  });
});
