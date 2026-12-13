// 16 R1 · mantener contra el NETO DE HOY en una venta (no contra el costo de los lotes). Puro. Datos inventados.
// Prueba dorada: tarifa 0,5 %, mínimo $ 10, IVA 20 %; venta de 100 a $ 100, costo $ 9.000.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { mantenerContraNetoDeHoy } from "@/operar/decision/neto-hoy";
import { resultadoDeVenta } from "@/operar/decision/equilibrio";
import type { TarifaSimulada } from "@/operar/simulador/tipos";
import { tarifaSimple } from "../tarifa/apoyo/tarifa.ficticio";

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const TARIFA: TarifaSimulada = tarifaSimple("VENTA", { porcentaje: D("0.5"), minimoPorOrden: D(10), ivaPct: D(20) });
const Q = 100n;
const P_LIM = D(100);
const trayectorias = (mes3: readonly number[]) => new Map<number, ArrayLike<number>>([[3, mes3]]);
const en3 = (mes3: readonly number[], cantidad = Q) => {
  const r = mantenerContraNetoDeHoy({ cantidad, precioLimite: P_LIM, tarifaVenta: TARIFA, trayectorias: trayectorias(mes3) });
  return r.horizontes.find((h) => h.mes === 3)!;
};

describe("prueba dorada", () => {
  it("N_hoy 9.940, ganancia 940, recompra 95 y precio para no perder 95", () => {
    const r = mantenerContraNetoDeHoy({ cantidad: Q, precioLimite: P_LIM, tarifaVenta: TARIFA, trayectorias: trayectorias([100]) });
    expect(r.netoHoy.toFixed()).toBe("9940");
    const v = resultadoDeVenta({ cantidad: Q, precioVenta: P_LIM, costoDeLotes: D(9000) }, { COMPRA: { ...TARIFA, lado: "COMPRA" }, VENTA: TARIFA });
    if (v.estado !== "CALCULADO") throw new Error("esperaba CALCULADO");
    expect(v.recibidoNeto.eq(r.netoHoy)).toBe(true);
    expect(v.gananciaRealizada.toFixed()).toBe("940");
    expect(v.recompra?.precioRecompra.toFixed()).toBe("95");
  });
  it("caso A: [104, 15, 112, 100, 97] → p_3 = 0,4", () => {
    expect(en3([104, 15, 112, 100, 97]).probabilidad).toBe(0.4);
  });
  it("caso B: [104, 112, 101, 100, 97] → p_3 = 0,6", () => {
    expect(en3([104, 112, 101, 100, 97]).probabilidad).toBe(0.6);
  });
  it("Δ del caso B a mano: mediana, p5 y p95 salen de N_i − N_hoy", () => {
    const g = en3([104, 112, 101, 100, 97]).ganancia;
    // netos: 104→10337.6, 112→11132.8, 101→10039.4, 100→9940, 97→9641.8 ; Δ ordenados: −298.2, 0, 99.4, 397.6, 1192.8
    expect(g.mediana.toFixed()).toBe("99.4");
    expect(g.p5.toFixed()).toBe("-238.56");
    expect(g.p95.toFixed()).toBe("1033.76");
  });
});

describe("bordes", () => {
  it("Δ = 0 exacto no cuenta (mayor estricto)", () => {
    expect(en3([100, 100, 100]).probabilidad).toBe(0);
  });
  it("con un mínimo de comisión alto el N_hoy baja y la comparación usa esa misma tarifa", () => {
    const t = tarifaSimple("VENTA", { porcentaje: D("0.5"), minimoPorOrden: D(100), ivaPct: D(0) });
    const r = mantenerContraNetoDeHoy({ cantidad: Q, precioLimite: P_LIM, tarifaVenta: t, trayectorias: trayectorias([100.5]) });
    // valor 10.050, comisión máx(50,25; 100) = 100 → neto 9.950 > N_hoy 9.900 : sí cuenta
    expect(r.netoHoy.toFixed()).toBe("9900");
    expect(r.horizontes[0]!.probabilidad).toBe(1);
  });
  it("float: un precio de trayectoria 100.1 igual al de hoy Decimal('100.1') no cuenta como «más»", () => {
    const r = mantenerContraNetoDeHoy({ cantidad: Q, precioLimite: D("100.1"), tarifaVenta: TARIFA, trayectorias: trayectorias([100.1, 100.1, 100.1]) });
    expect(r.horizontes[0]!.probabilidad).toBe(0);
    expect(r.horizontes[0]!.ganancia.mediana.toFixed()).toBe("0");
  });
  it("sin trayectorias en un horizonte lanza RangeError", () => {
    expect(() => en3([])).toThrow(RangeError);
  });
  it("sin ningún horizonte devuelve horizontes vacíos y el N_hoy", () => {
    const r = mantenerContraNetoDeHoy({ cantidad: Q, precioLimite: P_LIM, tarifaVenta: TARIFA, trayectorias: new Map() });
    expect(r.horizontes).toEqual([]);
    expect(r.netoHoy.toFixed()).toBe("9940");
  });
  it("cantidad 0 o negativa y precio no positivo lanzan RangeError", () => {
    expect(() => en3([100], 0n)).toThrow(RangeError);
    expect(() => mantenerContraNetoDeHoy({ cantidad: Q, precioLimite: D(0), tarifaVenta: TARIFA, trayectorias: trayectorias([1]) })).toThrow(RangeError);
  });
  it("devuelve los horizontes en orden de mes y no cambia lo que recibe", () => {
    const entrada = new Map<number, ArrayLike<number>>([[6, [90, 120]], [1, [100, 101]]]);
    const r = mantenerContraNetoDeHoy({ cantidad: Q, precioLimite: P_LIM, tarifaVenta: TARIFA, trayectorias: entrada });
    expect(r.horizontes.map((h) => h.mes)).toEqual([1, 6]);
    expect(entrada.get(6)).toEqual([90, 120]);
  });
});
