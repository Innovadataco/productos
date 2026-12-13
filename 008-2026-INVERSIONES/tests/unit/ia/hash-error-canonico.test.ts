// E2' · ronda 4 · MEDIO de la revisión delta de seguridad · `jsonCanonico` lanza una clase PROPIA (`ErrorCanonico`, que extiende TypeError) y quien la recibe la reconoce con `instanceof`, no por el texto del mensaje.
// Rojo primero: hoy lanza TypeError sueltos. La huella no cambia (candado: mismos bytes). Datos inventados.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as hash from "@/ia/hash";

const { jsonCanonico } = hash;
const ErrorCanonico = (hash as unknown as { ErrorCanonico?: new (m: string) => TypeError }).ErrorCanonico;

const circular: Record<string, unknown> = {};
circular.yo = circular;
let profundo: unknown = "x";
for (let i = 0; i < 200; i += 1) profundo = { a: profundo };
const CASOS: readonly (readonly [string, unknown])[] = [
  ["un valor sin forma JSON (bigint)", { a: 1n }],
  ["un valor sin forma JSON (función)", { a: () => 1 }],
  ["un valor demasiado profundo", profundo],
  ["un ciclo", circular],
  ["un decimal", { a: 1.5 }],
  ["un cero negativo", { a: -0 }],
  ["un arreglo con huecos", [1, , 3]], // eslint-disable-line no-sparse-arrays
  ["un objeto que no es plano (Date)", { a: new Date(0) }],
];
const lanza = (v: unknown): unknown => {
  try {
    jsonCanonico(v);
  } catch (e) {
    return e;
  }
  return null;
};

describe("ErrorCanonico", () => {
  it("existe, extiende TypeError y su `name` sigue siendo «TypeError» (logs y códigos de src leen `.name`)", () => {
    expect(ErrorCanonico, "hash.ts debe exportar ErrorCanonico").toBeTypeOf("function");
    const e = new ErrorCanonico!("x");
    expect(e).toBeInstanceOf(TypeError);
    expect(e.name).toBe("TypeError");
  });
  it.each(CASOS)("%s lanza ErrorCanonico (que sigue siendo TypeError)", (_n, valor) => {
    const e = lanza(valor);
    expect(e).toBeInstanceOf(TypeError);
    expect(ErrorCanonico, "hash.ts debe exportar ErrorCanonico").toBeTypeOf("function");
    expect(e).toBeInstanceOf(ErrorCanonico);
  });
  it("CANDADO: ningún `throw` de hash.ts es un TypeError suelto (todos son de la clase)", () => {
    const fuente = readFileSync(new URL("../../../src/ia/hash.ts", import.meta.url), "utf8");
    expect(fuente.match(/new TypeError\(/g) ?? []).toHaveLength(0); // la clase usa `super(...)`; ningún `throw` crea un TypeError suelto
  });
});

describe("la huella no cambia (D-038)", () => {
  it("el JSON canónico y su sha256 de un caso fijo son los de siempre", () => {
    expect(jsonCanonico({ b: [1, "x", null, true], a: { z: 2, y: "é" } })).toBe('{"a":{"y":"é","z":2},"b":[1,"x",null,true]}');
    expect(hash.sha256Hex(jsonCanonico({ a: 1 }))).toBe("015abd7f5cc57a2dd94b7590f04ad8084273905ee33ec5cebeae62276a97f862");
  });
});
