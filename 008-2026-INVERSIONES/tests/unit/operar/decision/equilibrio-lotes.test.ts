// R-S4 · equilibrio de una VENTA (equilibrioDeLotes, bisección sobre S1) y su ajuste al tick (menorDelPaso).
// El paso del precio es el tick inferido de la historia (src/bolsa/tick.ts): 5 hasta < 5.000, 10 hasta < 10.000, 20 desde ahí.
// Los literales salen de una cuenta aparte con Decimal de Python (recorrido tick a tick), no del código.
// Oráculo: la ganancia realizada de `resultadoDeVenta` (S1). Datos inventados, tarifas ficticias.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { equilibrioDeLotes, menorDelPaso } from "@/operar/decision/calcular";
import { resultadoDeVenta, type TarifasDeLosDosLados } from "@/operar/decision/equilibrio";
import type { TarifaSimulada } from "@/operar/simulador/tipos";
import { tarifa, tarifaSimple } from "../tarifa/apoyo/tarifa.ficticio";

const D = (v: string | number) => new Prisma.Decimal(v);
const dosLados = (t: TarifaSimulada): TarifasDeLosDosLados => ({ COMPRA: { ...t, lado: "COMPRA" }, VENTA: { ...t, lado: "VENTA" } });
const TARIFAS = { simple: dosLados(tarifaSimple()), completa: dosLados(tarifa()) };

function ganancia(q: bigint, precio: Prisma.Decimal, costo: Prisma.Decimal, t: TarifasDeLosDosLados): Prisma.Decimal {
  const r = resultadoDeVenta({ cantidad: q, precioVenta: precio, costoDeLotes: costo }, t);
  if (r.estado !== "CALCULADO") throw new Error("se esperaba CALCULADO");
  return r.gananciaRealizada;
}
// El paso hacia abajo de un tick, escrito aparte del código (no usa src/bolsa/tick.ts).
const pasoDe = (p: Prisma.Decimal) => D(p.lte(5000) ? 5 : p.lte(10000) ? 10 : 20);

function exigirEquilibrio(q: bigint, costo: string, inicial: number, t: TarifasDeLosDosLados): Prisma.Decimal {
  const s = equilibrioDeLotes(q, D(costo), t, D(inicial));
  if (s === null) throw new Error("se esperaba un equilibrio");
  return s;
}
function revisarContraOraculo(q: bigint, costo: string, inicial: number, t: TarifasDeLosDosLados): Prisma.Decimal {
  const s = exigirEquilibrio(q, costo, inicial, t);
  expect(ganancia(q, s, D(costo), t).gte(0)).toBe(true);
  expect(ganancia(q, s.sub(pasoDe(s)), D(costo), t).lt(0)).toBe(true);
  return s;
}

describe("equilibrioDeLotes · el menor tick con ganancia ≥ 0", () => {
  it.each([
    ["simple", "55"],
    ["completa", "55"],
  ] as const)("precio de pocos pesos (paso de 5), tarifa %s: 100 acciones, costo 5300,55 → $ %s", (nombre, esperado) => {
    const s = revisarContraOraculo(100n, "5300.55", 50, TARIFAS[nombre]);
    expect(s.toFixed()).toBe(esperado);
  });
  it.each([
    ["simple", "1305"],
    ["completa", "1310"],
  ] as const)("precio de miles (paso de 5), tarifa %s: 37 acciones, costo 48.150 → $ %s", (nombre, esperado) => {
    const s = revisarContraOraculo(37n, "48150", 1300, TARIFAS[nombre]);
    expect(s.toFixed()).toBe(esperado);
    expect(s.mod(5).isZero()).toBe(true);
  });
  it("venta que YA está en ganancia: el equilibrio queda por debajo del precio de la orden", () => {
    const s = revisarContraOraculo(37n, "30000", 1300, TARIFAS.completa);
    expect(s.toFixed()).toBe("815");
    expect(s.lt(1300)).toBe(true);
  });
  it("venta en pérdida: el equilibrio queda por encima del precio de la orden (hay que duplicar el techo de la búsqueda)", () => {
    const s = revisarContraOraculo(10n, "90000", 100, TARIFAS.simple);
    expect(s.toFixed()).toBe("9030");
    expect(s.gt(100)).toBe(true);
  });
  it.each([
    ["justo bajo 5.000, paso de 5", "495000", "4965"],
    ["pasa de 5.000, paso de 10", "500000", "5020"],
    ["justo bajo 10.000, paso de 10", "990000", "9930"],
    ["pasa de 10.000, paso de 20", "1000137", "10040"],
  ])("rangos y bordes, %s: 100 acciones, costo %s → $ %s", (_n, costo, esperado) => {
    const s = revisarContraOraculo(100n, costo, 5000, TARIFAS.simple);
    expect(s.toFixed()).toBe(esperado);
  });
  it("el primer tick ($ 5) cuando la ganancia ya es ≥ 0 en él: no baja de ahí", () => {
    expect(exigirEquilibrio(100n, "100", 1000, TARIFAS.simple).toFixed()).toBe("5");
  });
  it("sin tarifa de un lado no hay equilibrio que buscar: null", () => {
    expect(equilibrioDeLotes(10n, D(1000), {}, D(100))).toBeNull();
  });
  it("determinista: dos corridas dan lo mismo", () => {
    expect(exigirEquilibrio(37n, "48150", 1300, TARIFAS.completa).eq(exigirEquilibrio(37n, "48150", 1300, TARIFAS.completa))).toBe(true);
  });
});

describe("menorDelPaso · candidato aceptado y candidato rechazado (el paso es el tick)", () => {
  const desde = (t: string) => (p: Prisma.Decimal) => p.gte(D(t));
  it("candidato aceptado: el primer tick por encima de `bajo`", () => {
    expect(menorDelPaso(D("1002.995"), D("1003.003"), desde("1002.999")).toString()).toBe("1005");
  });
  it("candidato RECHAZADO (el equilibrio cae entre el tick y `alto`): el tick de arriba de `alto`", () => {
    expect(menorDelPaso(D("1004.995"), D("1005.004"), desde("1005.003")).toString()).toBe("1010");
  });
  it("`bajo` justo en un tick (no gana): el siguiente, no el mismo", () => {
    expect(menorDelPaso(D(1000), D("1000.004"), desde("1000.003")).toString()).toBe("1005");
    expect(menorDelPaso(D(5000), D("5000.004"), desde("5000.003")).toString()).toBe("5010");
  });
  it("cruzando el borde: del último tick de 10 al primero de 20", () => {
    expect(menorDelPaso(D(9990), D("9990.004"), desde("9990.003")).toString()).toBe("10000");
    expect(menorDelPaso(D(10000), D("10000.004"), desde("10000.003")).toString()).toBe("10020");
  });
});
