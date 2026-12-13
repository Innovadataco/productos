// D-038 R5 · lo que entra a un jsonb: copia sin undefined, decimales a texto (el canónico de la huella solo admite enteros) y texto sin controles. Puro.
import { describe, expect, it } from "vitest";
import { jsonCanonico } from "@/ia/hash";
import { aJsonGuardable, sinControles } from "@/operar/guardadas/json";

describe("aJsonGuardable", () => {
  it("deja los enteros seguros, pasa los decimales a texto y quita lo que el JSON no lleva", () => {
    const v = aJsonGuardable({ a: 1, b: 0.8123, c: [2, 0.5, { d: -3.25 }], e: undefined, f: null, g: "x", h: true, i: -0 });
    expect(v).toEqual({ a: 1, b: "0.8123", c: [2, "0.5", { d: "-3.25" }], f: null, g: "x", h: true, i: 0 });
  });
  it("lo que devuelve siempre tiene forma canónica (no lanza en jsonCanonico)", () => {
    expect(() => jsonCanonico(aJsonGuardable({ p: 0.123456789, q: [1e21, 5e-7], r: { s: NaN, t: Infinity } }))).not.toThrow();
  });
  it("es una copia: no comparte objetos con la entrada", () => {
    const origen = { x: { y: 1 } };
    const copia = aJsonGuardable(origen) as { x: { y: number } };
    expect(copia.x).not.toBe(origen.x);
  });
  it("un valor que no es JSON (bigint) lanza en lugar de guardarse mal", () => {
    expect(() => aJsonGuardable({ n: 1n })).toThrow(TypeError);
  });
});

describe("sinControles", () => {
  it("quita los controles, el guion blando, las marcas de dirección, el BOM y U+0000, y deja el resto", () => {
    expect(sinControles(`a${"\u0000"}b${"\u0007"}c${"‮"}d${"­"}e${"﻿"}f${"​"}g 1.234,5 ñ`)).toBe("abcdefg 1.234,5 ñ");
  });
});
