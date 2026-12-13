// R2 · el rango de 12 meses y los huecos de la historia de una especie. Puro. Datos inventados.
import { describe, expect, it } from "vitest";
import { mayorHueco, rangoDeDoceMeses } from "@/operar/practico/rango";
import type { Cierre } from "@/proyecciones/tipos";

const c = (iso: string, precio: number): Cierre => ({ dia: new Date(`${iso}T00:00:00.000Z`), precio });
const CIERRES = [c("2027-01-04", 100), c("2027-01-05", 80), c("2027-01-06", 120), c("2027-01-07", 110)];

describe("rangoDeDoceMeses", () => {
  it("da el mínimo y el máximo con su día y dónde queda el límite (0 a 1)", () => {
    const r = rangoDeDoceMeses(CIERRES, "2027-01-04", 100)!;
    expect(r.minimo).toEqual({ precio: 80, dia: "2027-01-05" });
    expect(r.maximo).toEqual({ precio: 120, dia: "2027-01-06" });
    expect(r.posicion).toBeCloseTo(0.5, 12);
    expect(r.lado).toBe("DENTRO");
  });
  it("solo cuenta desde el día de inicio de la ventana", () => {
    const r = rangoDeDoceMeses(CIERRES, "2027-01-06", 115)!;
    expect(r.minimo.precio).toBe(110);
    expect(r.maximo.precio).toBe(120);
  });
  it("un límite fuera del rango queda por debajo o por encima, con la posición acotada", () => {
    expect(rangoDeDoceMeses(CIERRES, "2027-01-04", 50)).toMatchObject({ lado: "POR_DEBAJO", posicion: 0 });
    expect(rangoDeDoceMeses(CIERRES, "2027-01-04", 500)).toMatchObject({ lado: "POR_ENCIMA", posicion: 1 });
  });
  it("con el mismo mínimo y máximo no hay posición; sin cierres en la ventana, null", () => {
    expect(rangoDeDoceMeses([c("2027-01-04", 100), c("2027-01-05", 100)], "2027-01-04", 100)!.posicion).toBeNull();
    expect(rangoDeDoceMeses(CIERRES, "2028-01-01", 100)).toBeNull();
    expect(rangoDeDoceMeses([], "2027-01-01", 1)).toBeNull();
  });
  it("con precios iguales toma el primer día del mínimo y el último día del máximo", () => {
    const r = rangoDeDoceMeses([c("2027-01-04", 90), c("2027-01-05", 90), c("2027-01-06", 95), c("2027-01-07", 95)], "2027-01-04", 92)!;
    expect(r.minimo.dia).toBe("2027-01-04");
    expect(r.maximo.dia).toBe("2027-01-07");
  });
});

describe("mayorHueco", () => {
  it("avisa el mayor salto entre cierres si pasa de 10 días calendario", () => {
    const h = mayorHueco([c("2027-01-04", 1), c("2027-01-05", 1), c("2027-01-20", 1), c("2027-01-21", 1)], "2027-01-04", 10);
    expect(h).toEqual({ dias: 15, desde: "2027-01-05", hasta: "2027-01-20" });
  });
  it("con exactamente 10 días no avisa, y sin cierres tampoco", () => {
    expect(mayorHueco([c("2027-01-04", 1), c("2027-01-14", 1)], "2027-01-04", 10)).toBeNull();
    expect(mayorHueco([], "2027-01-04", 10)).toBeNull();
  });
  it("un festivo largo (4 días) no es hueco", () => {
    expect(mayorHueco([c("2027-03-18", 1), c("2027-03-22", 1)], "2027-03-18", 10)).toBeNull();
  });
});
