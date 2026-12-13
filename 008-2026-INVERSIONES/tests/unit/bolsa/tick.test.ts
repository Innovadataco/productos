// S-TICK · el salto de precio (tick) por rango, INFERIDO DE LA HISTORIA (cierres desde 2025-01-01): sin fuente oficial.
// Puro y exacto (Decimal). En los bordes (5.000, 10.000 y > 100.000) se usa el paso mayor y se marca `enBorde`.
// Datos inventados; solo precios sueltos, nunca una especie.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  alSiguienteTick,
  alTickAnterior,
  alTickMasCercano,
  pasoDe,
  TABLA_TICK_INFERIDA,
  TICK_INFERIDO,
  tickDe,
  unTickMas,
  unTickMenos,
} from "@/bolsa/tick";
import { crearPrng } from "@/proyecciones/prng";

const D = (v: string | number): Prisma.Decimal => new Prisma.Decimal(v);
const t = (f: (p: Prisma.Decimal) => Prisma.Decimal, p: string): string => f(D(p)).toFixed();

describe("la tabla inferida", () => {
  it("son tres rangos: < 5.000 de a 5, hasta < 10.000 de a 10 y de 10.000 en adelante de a 20", () => {
    expect(TABLA_TICK_INFERIDA.map((f) => [f.desde.toFixed(), f.hasta.toFixed(), f.paso.toFixed()])).toEqual([
      ["0", "5000", "5"],
      ["5000", "10000", "10"],
      ["10000", "100000", "20"],
    ]);
  });
  it("dice de dónde sale: inferida de la historia, vigente desde 2025-01-01, sin fuente oficial", () => {
    expect(TICK_INFERIDO.fuente).toBe("INFERIDA_DE_LA_HISTORIA");
    expect(TICK_INFERIDO.vigenteDesde).toBe("2025-01-01");
    expect(TICK_INFERIDO.rotulo).toBe("inferida de la historia (2025-2026), sin fuente oficial");
  });
  it("está congelada: nadie la cambia por fuera", () => {
    expect(Object.isFrozen(TABLA_TICK_INFERIDA)).toBe(true);
    expect(TABLA_TICK_INFERIDA.every((f) => Object.isFrozen(f))).toBe(true);
    expect(Object.isFrozen(TICK_INFERIDO)).toBe(true);
  });
});

describe("pasoDe · el paso del rango y si el precio cae en un borde", () => {
  it.each([
    ["0.01", "5", false],
    ["1234", "5", false],
    ["4999.99", "5", false],
    ["5000", "10", true],
    ["5000.01", "10", false],
    ["9999.99", "10", false],
    ["10000", "20", true],
    ["10000.01", "20", false],
    ["85000", "20", false],
    ["100000", "20", false],
    ["100000.01", "20", true],
    ["250000", "20", true],
  ])("precio %s: paso %s, enBorde %s", (precio, paso, enBorde) => {
    const r = pasoDe(D(precio));
    expect(r.paso.toFixed()).toBe(paso);
    expect(r.enBorde).toBe(enBorde);
  });
  it.each([D(0), D(-1), D(NaN), D(Infinity), "10", null, undefined, 10])("rechaza un precio inválido (%s) con TICK_PRECIO_INVALIDO", (malo) => {
    expect(() => pasoDe(malo as never)).toThrow(RangeError);
    expect(() => pasoDe(malo as never)).toThrow("TICK_PRECIO_INVALIDO");
  });
});

describe("alSiguienteTick · el menor tick ≥ precio (hacia arriba)", () => {
  it.each([
    ["1", "5"], ["5", "5"], ["4996", "5000"], ["5000", "5000"], ["5001", "5010"], ["9991", "10000"], ["10001", "10020"],
    ["4613.27", "4615"], ["1000", "1000"], ["100000.01", "100020"], ["0.01", "5"],
  ])("%s sube a %s", (p, esperado) => expect(t(alSiguienteTick, p)).toBe(esperado));
});

describe("alTickAnterior · el mayor tick ≤ precio (hacia abajo)", () => {
  it.each([
    ["4", "0"], ["5", "5"], ["4999", "4995"], ["5000", "5000"], ["5009", "5000"], ["9999", "9990"], ["10019", "10000"],
    ["4613.27", "4610"], ["100000.01", "100000"],
  ])("%s baja a %s", (p, esperado) => expect(t(alTickAnterior, p)).toBe(esperado));
});

describe("unTickMas y unTickMenos · el tick vecino ESTRICTO", () => {
  it("de 0 (sin precio todavía) el primer tick es 5", () => expect(t(unTickMas, "0")).toBe("5"));
  it.each([["5000", "5010"], ["4995", "5000"], ["9990", "10000"], ["10000", "10020"], ["1000", "1005"], ["0.01", "5"], ["1000.5", "1005"]])(
    "un tick más que %s es %s", (p, esperado) => expect(t(unTickMas, p)).toBe(esperado),
  );
  it.each([["5000", "4995"], ["5010", "5000"], ["10000", "9990"], ["10020", "10000"], ["1000", "995"], ["5", "0"], ["3", "0"], ["1004.5", "1000"]])(
    "un tick menos que %s es %s", (p, esperado) => expect(t(unTickMenos, p)).toBe(esperado),
  );
});

describe("alTickMasCercano · el más cercano; en empate, el de arriba; nunca 0", () => {
  it.each([
    ["4612", "4610"], ["4613.27", "4615"], ["4612.5", "4615"], ["1", "5"], ["2.4", "5"], ["4999", "5000"], ["5004", "5000"], ["5005", "5010"],
    ["10009", "10000"], ["10010", "10020"], ["4615", "4615"],
  ])("%s queda en %s", (p, esperado) => expect(t(alTickMasCercano, p)).toBe(esperado));
});

describe("propiedades con 5.000 precios al azar (semilla fija)", () => {
  const prng = crearPrng(27_015);
  const precios = Array.from({ length: 5000 }, () => D(prng.enteroMenorQue(12_000_000) + 1).div(100));
  it("el tick de arriba está a menos de un paso, el de abajo a menos de un paso y el cercano es uno de los dos", () => {
    const malos = precios.filter((p) => {
      const arriba = alSiguienteTick(p);
      const abajo = alTickAnterior(p);
      const cerca = alTickMasCercano(p);
      const { paso } = pasoDe(p);
      const entre = arriba.gte(p) && abajo.lte(p) && arriba.sub(p).lt(paso.mul(2)) && p.sub(abajo).lt(paso.mul(2));
      const vecinos = arriba.sub(abajo).eq(0) || arriba.sub(abajo).lte(paso.mul(2));
      const unoDeLosDos = cerca.eq(arriba) || cerca.eq(abajo);
      return !(entre && vecinos && unoDeLosDos && cerca.gt(0));
    });
    expect(malos.length).toBe(0);
  });
  it("todo tick es múltiplo de 5 y, desde 5.000, de 10 (y desde 10.000, de 20)", () => {
    const malos = precios.map(alSiguienteTick).filter((x) => !x.mod(5).isZero() || (x.gte(5000) && !x.mod(10).isZero()) || (x.gte(10000) && !x.mod(20).isZero()));
    expect(malos.length).toBe(0);
  });
  it("entre un tick y su vecino no hay otro: unTickMas(unTickMenos(x)) vuelve a x", () => {
    const malos = precios.map(alSiguienteTick).filter((x) => x.gt(5) && !unTickMas(unTickMenos(x)).eq(x));
    expect(malos.length).toBe(0);
  });
  it("es determinista y no muta su entrada", () => {
    const p = D("4613.27");
    expect(alSiguienteTick(p).eq(alSiguienteTick(p))).toBe(true);
    expect(p.toFixed()).toBe("4613.27");
  });
});

describe("tickDe · el rótulo que acompaña al resultado", () => {
  it("sin precios en borde: fuente, rótulo y enBorde false", () => {
    expect(tickDe([D("4613.27"), D(1000)])).toEqual({ fuente: "INFERIDA_DE_LA_HISTORIA", rotulo: TICK_INFERIDO.rotulo, enBorde: false });
  });
  it("si ALGÚN precio cae en un borde, enBorde true", () => {
    expect(tickDe([D("4613.27"), D(5000)]).enBorde).toBe(true);
    expect(tickDe([D(10000)]).enBorde).toBe(true);
    expect(tickDe([D("150000")]).enBorde).toBe(true);
  });
  it("sin precios: enBorde false", () => {
    expect(tickDe([]).enBorde).toBe(false);
  });
});
