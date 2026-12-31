import { describe, expect, test } from "vitest";
import { ErrorMostrable, motivoMostrable } from "@/errores";

const CON_CLAVE = "postgresql://rol:clave-inventada@base.example/x";

describe("motivoMostrable", () => {
  test("de un error propio, su mensaje; también si es de una clase derivada", () => {
    class Derivado extends ErrorMostrable {}
    expect(motivoMostrable(new ErrorMostrable("falta algo (inventado)"))).toBe("falta algo (inventado)");
    expect(motivoMostrable(new Derivado("otra cosa (inventada)"))).toBe("otra cosa (inventada)");
  });

  test("de un error ajeno, solo la clase", () => {
    expect(motivoMostrable(new TypeError(CON_CLAVE))).toBe("error no previsto (TypeError)");
    expect(motivoMostrable(new Error(CON_CLAVE, { cause: new ErrorMostrable("dentro") }))).toBe("error no previsto (Error)");
  });

  test("el nombre se puede cambiar: ni `name` ni una clase con un nombre raro dejan pasar texto", () => {
    expect(motivoMostrable(Object.assign(new Error("x"), { name: CON_CLAVE }))).toBe("error no previsto (Error)");
    const rara = { [CON_CLAVE]: class extends Error {} }[CON_CLAVE]!;
    expect(motivoMostrable(new rara("x"))).toBe("error no previsto (Error)");
  });

  test("dice el código del sistema o de Node, y solo si tiene esa forma", () => {
    const con = (code: unknown) => motivoMostrable(Object.assign(new Error(CON_CLAVE), { code }));
    expect(con("ERR_MODULE_NOT_FOUND")).toBe("error no previsto (Error, ERR_MODULE_NOT_FOUND)");
    for (const raro of [CON_CLAVE, "con espacio", "", 5, null, Symbol("x")]) expect(con(raro)).toBe("error no previsto (Error)");
  });

  // Si lanzara, taparía el arranque fallido y la web quedaría atendiendo.
  test.each([null, undefined, {}, { name: Symbol("x") }, { name: 5 }])("nunca lanza, con el constructor en %j", (constructor) => {
    expect(motivoMostrable(Object.assign(new Error(CON_CLAVE), { constructor }))).toBe("error no previsto (Error)");
  });

  test("tampoco lanza ni deja pasar texto con un objeto que falla al leerlo", () => {
    const falla = () => {
      throw new Error(CON_CLAVE);
    };
    const hostiles = ["constructor", "code"].map((campo) => Object.defineProperty(new Error("x"), campo, { get: falla }));
    const propio = Object.defineProperty(new ErrorMostrable("x"), "message", { get: falla });
    const sinTexto = Object.defineProperty(new ErrorMostrable("x"), "message", { value: Symbol("x") });
    for (const raro of [...hostiles, propio, sinTexto, new Proxy(new Error("x"), { getPrototypeOf: falla })]) {
      expect(motivoMostrable(raro)).toBe("error desconocido");
    }
  });

  test.each([CON_CLAVE, undefined, null, { message: CON_CLAVE }])("lo que no es un Error no se vuelca", (lanzado) => {
    expect(motivoMostrable(lanzado)).toBe("error desconocido");
  });
});
