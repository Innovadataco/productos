// E2' · segunda ronda · #10 · candado: la versión vigente del veredicto está en la lista de las que traen señales (si sube a v6 y se olvida de sumarla, cae aquí). La v5 sigue (las filas v5 ya guardadas).
import { describe, expect, it } from "vitest";
import { VERSION_VEREDICTO } from "@/operar/decision/parametros";
import { SENALES_DE_VEREDICTO, senalesDeVeredicto, traeSenales, VEREDICTOS_CON_SENALES } from "@/operar/guardadas/versiones-con-senales";
import { VERSION_SENALES } from "@/operar/senales/version";

describe("VEREDICTOS_CON_SENALES", () => {
  it("trae la versión vigente del veredicto", () => {
    expect(VEREDICTOS_CON_SENALES).toContain(VERSION_VEREDICTO);
  });
  it("E3' T5a · el mapa da a la versión vigente del veredicto la versión vigente de las señales, y la v5 conserva «senales-v1»", () => {
    expect(senalesDeVeredicto(VERSION_VEREDICTO)).toBe(VERSION_SENALES);
    expect(senalesDeVeredicto("veredicto-v5")).toBe("senales-v1");
    expect(Object.keys(SENALES_DE_VEREDICTO)).toEqual([...VEREDICTOS_CON_SENALES]);
    for (const v of ["veredicto-v4", "__proto__", "toString", "constructor", undefined, null, 6]) expect(senalesDeVeredicto(v)).toBeUndefined();
  });
  it("conserva la v5 y no reconoce las v2, v3 y v4 ni valores raros", () => {
    expect(VEREDICTOS_CON_SENALES).toContain("veredicto-v5");
    for (const v of ["veredicto-v2", "veredicto-v3", "veredicto-v4", undefined, null, 5, {}]) expect(traeSenales(v)).toBe(false);
    expect(traeSenales("veredicto-v5")).toBe(true);
  });
});
