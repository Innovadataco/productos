import { describe, expect, test } from "vitest";
import { GRAVEDADES, POSTURAS, TEMA_OTRO } from "@/clasificador/etiquetas";

describe("etiquetas", () => {
  test("las posturas son las cuatro del radicado y no se pueden cambiar", () => {
    expect(POSTURAS).toEqual(["a_favor", "en_contra", "sin_postura", "no_habla_de_el"]);
    expect(Object.isFrozen(POSTURAS)).toBe(true);
  });

  test("las gravedades son las tres del radicado y no se pueden cambiar", () => {
    expect(GRAVEDADES).toEqual(["baja", "media", "alta"]);
    expect(Object.isFrozen(GRAVEDADES)).toBe(true);
  });

  test("el tema de reserva es «otro»", () => {
    expect(TEMA_OTRO).toBe("otro");
  });
});
