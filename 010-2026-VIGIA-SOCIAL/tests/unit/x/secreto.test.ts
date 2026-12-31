import { inspect } from "node:util";
import { describe, expect, test } from "vitest";
import { crearRegistro } from "@/registro/log";
import { ErrorXConfiguracion } from "@/x/errores";
import { Secreto } from "@/x/secreto";

const CENTINELA = "centinela-inventado";

describe("Secreto", () => {
  test("entrega el valor solo al pedirlo con revelar", () => {
    expect(new Secreto(CENTINELA).revelar()).toBe(CENTINELA);
  });

  test("no aparece en JSON, String, plantilla ni inspect", () => {
    const secreto = new Secreto(CENTINELA);
    const salidas = [
      JSON.stringify({ secreto }),
      String(secreto),
      `${secreto}`,
      inspect(secreto, { showHidden: true, depth: 5 }),
      inspect({ anidado: { secreto } }),
    ];
    for (const salida of salidas) {
      expect(salida).not.toContain(CENTINELA);
      expect(salida).toContain("[secreto]");
    }
    expect(Object.keys(secreto)).toEqual([]);
  });

  test("no aparece en el registro", () => {
    const lineas: string[] = [];
    const registro = crearRegistro({ nivel: "info", escribir: (l) => lineas.push(l) });
    registro.info("prueba", { token: new Secreto(CENTINELA) });
    expect(lineas.join("")).not.toContain(CENTINELA);
    expect(lineas.join("")).toContain("[secreto]");
  });

  test.each([[""], [undefined], [null], [42]])("rechaza un valor que no es texto con contenido: %s", (valor) => {
    expect(() => new Secreto(valor as unknown as string)).toThrow(ErrorXConfiguracion);
  });
});
