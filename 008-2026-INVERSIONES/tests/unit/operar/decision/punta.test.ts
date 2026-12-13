// S-PUNTA · la fórmula del costo del spread (pura): medio spread por lado contra el precio medio, ((venta − compra) / 2 por acción en
// cada operación), reportado APARTE de la comisión. Datos inventados (FICTICIA-*, 2027).
import { describe, expect, it } from "vitest";
import { costoDePunta, type Punta } from "@/operar/decision/punta";
import { D } from "./apoyo/calculos.ficticio";

const punta = (compra: string, venta: string, hora: string | null = null): Punta => ({ compra: D(compra), venta: D(venta), hora });

describe("costoDePunta", () => {
  it("compra 1.295 y venta 1.305: spread 10, punto medio 1.300, 0,7692 % del medio; medio spread 5 por acción", () => {
    const r = costoDePunta(punta("1295", "1305"), 37n);
    expect(r.spread.toFixed()).toBe("10");
    expect(r.medio.toFixed()).toBe("1300");
    expect(r.spreadPct.toDecimalPlaces(4).toFixed()).toBe("0.7692");
    expect(r.costoPorAccion.toFixed()).toBe("5");
    expect(r.costoTotal.toFixed()).toBe("185");
  });

  it("la fórmula es la misma en una compra y en una venta: depende solo de la punta y la cantidad", () => {
    expect(costoDePunta(punta("2400.5", "2403"), 1000n).costoTotal.toFixed()).toBe("1250");
  });

  it("conserva los decimales sin punto flotante: 0,1 + 0,2 de spread", () => {
    const r = costoDePunta(punta("100.1", "100.3"), 3n);
    expect(r.spread.toFixed()).toBe("0.2");
    expect(r.medio.toFixed()).toBe("100.2");
    expect(r.costoTotal.toFixed()).toBe("0.3");
  });

  it("límite: compra igual a venta, spread cero y costo cero", () => {
    const r = costoDePunta(punta("1300", "1300"), 37n);
    expect(r.spread.toFixed()).toBe("0");
    expect(r.spreadPct.toFixed()).toBe("0");
    expect(r.costoTotal.toFixed()).toBe("0");
  });

  it("límite: cantidad cero da costo total cero pero el spread sigue", () => {
    const r = costoDePunta(punta("1295", "1305"), 0n);
    expect(r.costoTotal.toFixed()).toBe("0");
    expect(r.spread.toFixed()).toBe("10");
  });

  it("cantidad grande (10 mil millones de acciones) sin perder cifras", () => {
    expect(costoDePunta(punta("1295", "1305"), 10_000_000_000n).costoTotal.toFixed()).toBe("50000000000");
  });

  it("el precio mínimo (un centavo) no divide por cero", () => {
    const r = costoDePunta(punta("0.01", "0.02"), 100n);
    expect(r.medio.toFixed()).toBe("0.015");
    expect(r.costoTotal.toFixed()).toBe("0.5");
  });

  it("no cambia lo que recibe", () => {
    const p = punta("1295", "1305", "10:35");
    const antes = JSON.stringify({ c: p.compra, v: p.venta, h: p.hora });
    costoDePunta(p, 5n);
    expect(JSON.stringify({ c: p.compra, v: p.venta, h: p.hora })).toBe(antes);
  });

  it.each([
    ["compra mayor que venta", "1310", "1305"],
    ["compra cero", "0", "1305"],
    ["compra negativa", "-1", "1305"],
    ["venta cero", "0", "0"],
  ])("una punta inválida (%s) es un error de quien llama", (_n, c, v) => {
    expect(() => costoDePunta(punta(c, v), 1n)).toThrow(RangeError);
  });
  it("una cantidad negativa es un error de quien llama", () => {
    expect(() => costoDePunta(punta("1295", "1305"), -1n)).toThrow(RangeError);
  });
});
