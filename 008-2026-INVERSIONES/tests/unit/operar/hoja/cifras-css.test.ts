// H10-REV MEDIO-5 · CSS de las dos cifras de la hoja: no son una grilla fija de dos columnas (a 375 px un monto de 9 dígitos no cabe en 150 px y la cifra de un lado
// pisa a la del otro); son cajas que se acomodan en una fila mientras caben y bajan a otra fila cuando no, sin partir el número. El comportamiento real
// (medido en el navegador) lo prueba el e2e; esto cuida que el CSS no vuelva a la grilla. Con control positivo y negativo sobre CSS inventado. Inventado.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { declaraciones } from "./apoyo-css";

const css = readFileSync(new URL("../../../../src/app/operar/hoja/hoja.css", import.meta.url), "utf8");

/** ¿La regla dispone dos columnas fijas (`grid` con `repeat(2…)` o dos `fr`)? */
export const esGrillaDeDos = (d: Record<string, string>): boolean => {
  const columnas = d["grid-template-columns"] ?? "";
  return /repeat\(\s*2\b/.test(columnas) || (columnas.match(/\dfr\b/g) ?? []).length === 2;
};

describe("el detector de la prueba", () => {
  it("muerde la grilla de dos columnas y deja pasar la fila que se acomoda", () => {
    expect(esGrillaDeDos(declaraciones(".a { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }", ".a"))).toBe(true);
    expect(esGrillaDeDos(declaraciones(".a { display: grid; grid-template-columns: 1fr 1fr; }", ".a"))).toBe(true);
    expect(esGrillaDeDos(declaraciones(".a { display: flex; flex-wrap: wrap; }", ".a"))).toBe(false);
  });
});

describe("hoja.css · las dos cifras", () => {
  const cifras = declaraciones(css, ".hoja-cifras");
  it("`.hoja-cifras` no es una grilla de dos columnas fijas: es una fila que envuelve", () => {
    expect(esGrillaDeDos(cifras)).toBe(false);
    expect(cifras["display"]).toBe("flex");
    expect(cifras["flex-wrap"]).toBe("wrap");
  });
  it("cada cifra crece para llenar su fila, parte de cero (la base la da su número y no la nota, que envuelve) y no se encoge por debajo de él (nada de min-width: 0)", () => {
    const caja = declaraciones(css, ".hoja-cifras > div");
    expect(caja["flex"]).toBe("1 1 0");
    expect(caja["min-width"]).not.toBe("0");
  });
  it("el número no se parte (nowrap) y sigue grande y con tamaño acotado", () => {
    const n = declaraciones(css, ".hoja-cifra");
    expect(n["white-space"]).toBe("nowrap");
    expect(n["font-size"]).toMatch(/^clamp\(/);
  });
});
