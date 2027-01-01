import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { leerArgumentos } from "@/comandos/argumentos";

const C = "cliente-inventado";

describe("argumentos de la baja y de la conexión con X", () => {
  test("la baja admite la opción", () => {
    expect(leerArgumentos(["baja", "--cliente", C, "--aunque-x-no-responda"])).toEqual({
      comando: "baja", clienteId: C, aunqueXNoResponda: true,
    });
  });

  test("duena, cambiar-cuenta y borrar-lo-leido", () => {
    expect(leerArgumentos(["duena", "--cliente", C, "--usuario", "inventada"])).toEqual({
      comando: "duena", datos: { clienteId: C, usuario: "inventada" },
    });
    for (const comando of ["cambiar-cuenta", "borrar-lo-leido"]) {
      expect(leerArgumentos([comando, "--cliente", C])).toEqual({ comando, datos: { clienteId: C } });
      expect(leerArgumentos([comando, "--cliente", C, "--confirmar", C])).toEqual({
        comando, datos: { clienteId: C, confirmar: C },
      });
    }
  });

  test.each([
    [["duena", "--cliente", C]],
    [["duena", "--usuario", "x"]],
    [["cambiar-cuenta"]],
    [["cambiar-cuenta", "--cliente", C, "--confirmar"]],
    [["borrar-lo-leido", "--cliente", C, "--aunque-x-no-responda"]],
    [["baja", "--cliente", C, "--aunque-x-no-responda", "--aunque-x-no-responda"]],
  ])("rechaza %o con la forma de uso", (argumentos) => {
    expect(() => leerArgumentos(argumentos)).toThrow(/Uso:/);
  });

  test("package.json los nombra", () => {
    const { scripts } = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8")) as {
      scripts: Record<string, string>;
    };
    expect(Object.entries(scripts).filter(([nombre]) => nombre.startsWith("x:"))).toEqual(
      ["duena", "cambiar-cuenta", "borrar-lo-leido"].map((c) => [`x:${c}`, `tsx src/comandos/principal.ts ${c}`]),
    );
  });
});
