// H10-REV MEDIO-2 · el contador de «Reintentar» de la hoja (`?reintento=`): un entero acotado que solo sirve para que la URL cambie y el navegador
// recargue (con la misma URL y el ancla, solo se desplazaba). Lo que no es un entero de 0 a TOPE no se cree. Inventado.
import { describe, expect, it } from "vitest";
import { enlaceDeReintento, leerReintento, TOPE_REINTENTO } from "@/app/operar/hoja/reintento";

const ID = "cm0000000000000000000id01";

describe("leerReintento", () => {
  it("un entero de 0 al tope pasa tal cual", () => {
    expect([leerReintento("0"), leerReintento("7"), leerReintento(String(TOPE_REINTENTO))]).toEqual([0, 7, TOPE_REINTENTO]);
  });
  it("lo que no es un entero en texto (negativo, decimal, exponente, hexadecimal, con espacios, vacío, lista, número, nada) es 0", () => {
    for (const v of ["-1", "1.5", "1e3", "0x10", " 4", "4 ", "", "abc", "+3", ["1", "2"], 5, null, undefined, {}]) expect(leerReintento(v), String(v)).toBe(0);
  });
  it("un exceso se acota al tope y un número gigante no se desborda", () => {
    expect(leerReintento(String(TOPE_REINTENTO + 1))).toBe(TOPE_REINTENTO);
    expect(leerReintento("9".repeat(400))).toBe(TOPE_REINTENTO);
  });
  it("ceros a la izquierda valen lo que valen", () => {
    expect(leerReintento("007")).toBe(7);
  });
});

describe("enlaceDeReintento", () => {
  it("sube de a uno, con la especie y el ancla de la hoja", () => {
    expect(enlaceDeReintento(ID, 0)).toBe(`/operar?especie=${ID}&reintento=1#hoja`);
    expect(enlaceDeReintento(ID, 8)).toBe(`/operar?especie=${ID}&reintento=9#hoja`);
  });
  it("al llegar al tope vuelve a 1: nunca repite la URL actual", () => {
    expect(enlaceDeReintento(ID, TOPE_REINTENTO)).toBe(`/operar?especie=${ID}&reintento=1#hoja`);
    for (let n = 0; n <= TOPE_REINTENTO; n += 1) expect(enlaceDeReintento(ID, n)).not.toContain(`reintento=${n}#`);
  });
  it("la especie va codificada", () => {
    expect(enlaceDeReintento("a b&c", 0)).toBe("/operar?especie=a%20b%26c&reintento=1#hoja");
  });
});
