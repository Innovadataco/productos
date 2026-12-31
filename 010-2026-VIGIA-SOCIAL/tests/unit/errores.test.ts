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

  test.each([CON_CLAVE, undefined, null, { message: CON_CLAVE }])("lo que no es un Error no se vuelca", (lanzado) => {
    expect(motivoMostrable(lanzado)).toBe("error desconocido");
  });
});
