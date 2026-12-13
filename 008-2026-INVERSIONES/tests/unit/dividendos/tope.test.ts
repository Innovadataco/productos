// El tope de filas de las lecturas: se pide TOPE + 1 y, si llega la de más, se corta en el tope y se AVISA (nunca en silencio).
import { describe, expect, it } from "vitest";
import { TOPE_FILAS, acotar, avisoDeTope } from "@/dividendos/tope";

describe("acotar", () => {
  it("con menos filas que el tope, o justo el tope, no pasó el tope y no corta", () => {
    expect(acotar([1, 2], 3)).toEqual({ filas: [1, 2], pasoElTope: false });
    expect(acotar([1, 2, 3], 3)).toEqual({ filas: [1, 2, 3], pasoElTope: false });
  });

  it("con una fila de más (la que se pidió de sobra): corta en el tope y avisa", () => {
    expect(acotar([1, 2, 3, 4], 3)).toEqual({ filas: [1, 2, 3], pasoElTope: true });
  });

  it("sin filas, nada; no muta la entrada", () => {
    const entrada = [1, 2, 3, 4];
    acotar(entrada, 3);
    expect(entrada).toEqual([1, 2, 3, 4]);
    expect(acotar([], 3)).toEqual({ filas: [], pasoElTope: false });
  });

  it("el tope por omisión son 50.000 filas y el aviso dice cuál lectura y cuánto, sin cifras del portafolio", () => {
    expect(TOPE_FILAS).toBe(50_000);
    expect(avisoDeTope("decretos", 3)).toBe("Hay más de 3 filas de decretos: se muestran las primeras 3; el resultado puede estar incompleto.");
  });
});
