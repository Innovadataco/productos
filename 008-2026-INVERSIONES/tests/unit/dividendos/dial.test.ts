// El dial de la rentabilidad por dividendo (SVG, medio círculo): la escala es DINÁMICA, de al menos 1 %, redondeada hacia arriba al siguiente 0,5 %
// sobre el mayor valor mostrado; el valor se acota a la escala (el texto de la pantalla dice el valor real); la marca del promedio solo en el dial del
// portafolio. Es un dato informativo: sin umbral y sin color de riesgo. Geometría del mockup aprobado (centro 100,100; radio 80).
import { describe, expect, it } from "vitest";
import { ESCALA_MINIMA_PCT, PASO_ESCALA_PCT, escalaDelDial, geometriaDial } from "@/dividendos/dial";

describe("escalaDelDial · dinámica, mínimo 1 %, hacia arriba al siguiente 0,5 %", () => {
  it("las constantes: mínimo 1 y paso 0,5", () => {
    expect([ESCALA_MINIMA_PCT, PASO_ESCALA_PCT]).toEqual([1, 0.5]);
  });

  it.each([
    [[0.45, 0.44, 0.48, 0.4], 1],
    [[0], 1],
    [[], 1],
    [[1], 1],
    [[1.01], 1.5],
    [[1.2], 1.5],
    [[1.5], 1.5],
    [[1.51], 2],
    [[0.45, 2.3], 2.5],
    [[7.04], 7.5],
  ])("%j → %d %", (valores, esperada) => {
    expect(escalaDelDial(valores)).toBe(esperada);
  });

  it("ignora los null (especies sin costo), los negativos y lo que no es finito", () => {
    expect(escalaDelDial([null, 0.5, null])).toBe(1);
    expect(escalaDelDial([-3, Number.NaN, Number.POSITIVE_INFINITY, 1.2])).toBe(1.5);
  });
});

describe("geometriaDial · el arco", () => {
  it("el fondo es el medio círculo completo, el mismo del mockup", () => {
    expect(geometriaDial(0.45, 1).fondo).toBe("M20.0 100.0A80 80 0 0 1 180.0 100.0");
  });

  it.each([
    [0.45, "M20.0 100.0A80 80 0 0 1 87.5 21.0"],
    [0.44, "M20.0 100.0A80 80 0 0 1 85.0 21.4"],
    [0.48, "M20.0 100.0A80 80 0 0 1 95.0 20.2"],
    [0.4, "M20.0 100.0A80 80 0 0 1 75.3 23.9"],
    [0.5, "M20.0 100.0A80 80 0 0 1 100.0 20.0"],
    [1, "M20.0 100.0A80 80 0 0 1 180.0 100.0"],
  ])("el valor %d en la escala de 1 %% llena %s", (valor, relleno) => {
    const g = geometriaDial(valor, 1);
    expect(g.relleno).toBe(relleno);
    expect(g.fraccion).toBeCloseTo(valor, 10);
  });

  it("con otra escala el mismo valor llena menos: 0,5 % en una escala de 2 % es un cuarto", () => {
    expect(geometriaDial(0.5, 2).fraccion).toBeCloseTo(0.25, 10);
  });

  it("cero: no hay arco que pintar (relleno null) y la fracción es 0", () => {
    const g = geometriaDial(0, 1);
    expect([g.relleno, g.fraccion, g.lleno]).toEqual([null, 0, false]);
  });

  it("un valor que pasa la escala se acota: el dial se llena (lleno), sin salirse del medio círculo", () => {
    const g = geometriaDial(3.2, 1.5);
    expect([g.fraccion, g.lleno, g.relleno]).toEqual([1, true, "M20.0 100.0A80 80 0 0 1 180.0 100.0"]);
  });

  it("negativo o no finito: se trata como cero (nunca un arco al revés ni NaN en el SVG)", () => {
    for (const malo of [-0.2, Number.NaN, Number.NEGATIVE_INFINITY]) {
      const g = geometriaDial(malo, 1);
      expect([g.fraccion, g.relleno], String(malo)).toEqual([0, null]);
    }
    expect(geometriaDial(Number.POSITIVE_INFINITY, 1).fraccion).toBe(1);
  });

  it("una escala que no sirve (0, negativa, NaN) cae al mínimo de 1 %", () => {
    for (const mala of [0, -1, Number.NaN]) expect(geometriaDial(0.5, mala).escalaPct, String(mala)).toBe(1);
  });

  it("ningún número del SVG es NaN ni Infinity, en ninguna combinación", () => {
    for (const v of [0, 0.01, 0.45, 1, 2, 99, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      for (const e of [1, 1.5, 7.5]) {
        const g = geometriaDial(v, e, v);
        expect(`${g.fondo}${g.relleno ?? ""}${JSON.stringify(g.marca)}`, `${v}/${e}`).not.toMatch(/NaN|Infinity/);
      }
    }
  });
});

describe("geometriaDial · la marca del promedio (solo en el dial del portafolio)", () => {
  it("sin promedio, no hay marca; con promedio, una raya radial del arco hacia afuera, en su ángulo", () => {
    expect(geometriaDial(0.45, 1).marca).toBeNull();
    expect(geometriaDial(0.45, 1, null).marca).toBeNull();
    expect(geometriaDial(0.45, 1, 0.44).marca).toEqual({ x1: 87.6, y1: 35.2, x2: 82.4, y2: 7.7 });
  });

  it("el promedio también se acota a la escala: al final del arco, nunca fuera del medio círculo", () => {
    expect(geometriaDial(0.45, 1, 5).marca).toEqual({ x1: 166, y1: 100, x2: 194, y2: 100 });
  });

  it("promedio cero o negativo: la raya queda en el arranque del arco, sin NaN", () => {
    expect(geometriaDial(0.45, 1, 0).marca).toEqual({ x1: 34, y1: 100, x2: 6, y2: 100 });
    expect(geometriaDial(0.45, 1, -2).marca).toEqual({ x1: 34, y1: 100, x2: 6, y2: 100 });
  });
});
