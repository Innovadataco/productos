// S-PUNTA · calcularTodo con la punta opcional: sin ella el resultado es IDÉNTICO al de siempre (ni la clave `punta`); con ella suma el
// spread y su costo (medio spread por lado, aparte de la comisión) y NO cambia nada más, en particular ninguna cifra de la decisión ni del equilibrio (D-039: ya no hay veredicto). Datos inventados.
import { describe, expect, it } from "vitest";
import type { EntradaCalcular } from "@/operar/decision/calcular";
import type { Punta } from "@/operar/decision/punta";
import { compra, D, reglaFicticia, venta } from "./apoyo/calculos.ficticio";

const PUNTA: Punta = { compra: D("1295"), venta: D("1305"), hora: "10:35" };
const con = (c: Partial<EntradaCalcular> = {}): Partial<EntradaCalcular> => ({ ...c, punta: PUNTA });

describe("calcularTodo sin punta", () => {
  it("igualdad: ni la clave `punta` en una compra ni en una venta", () => {
    expect("punta" in compra()).toBe(false);
    expect("punta" in venta()).toBe(false);
  });
  it("una punta undefined explícita es lo mismo que no darla", () => {
    expect(compra({ punta: undefined })).toEqual(compra());
    expect("punta" in compra({ punta: undefined })).toBe(false);
  });
});

describe("calcularTodo con punta", () => {
  it("COMPRA de 37: el spread, el punto medio, su porcentaje y el costo, todo como texto exacto", () => {
    const p = compra(con()).punta as unknown as Record<string, string | null>;
    expect(p).toMatchObject({ compra: "1295", venta: "1305", hora: "10:35", spread: "10", medio: "1300", costoPorAccion: "5", costoTotal: "185" });
    expect(Number(p["spreadPct"])).toBeCloseTo(0.76923, 4);
  });
  it("VENTA de 37: la misma fórmula, con la cantidad de la orden", () => {
    const p = venta("61250", con()).punta as unknown as Record<string, string | null>;
    expect(p).toMatchObject({ spread: "10", costoPorAccion: "5", costoTotal: "185" });
  });
  it("sin hora, la hora es null", () => {
    expect((compra({ punta: { ...PUNTA, hora: null } }).punta as unknown as { hora: null }).hora).toBeNull();
  });
  it("el costo del spread NO se suma a la comisión: el equilibrio y la comisión son los mismos con y sin punta", () => {
    expect(compra(con()).equilibrio).toEqual(compra().equilibrio);
    expect(venta("61250", con()).venta).toEqual(venta().venta);
  });
  it("el resultado queda congelado", () => {
    expect(Object.isFrozen(compra(con()).punta)).toBe(true);
  });
  it("lo demás del resultado es idéntico al de sin punta (solo se suma la clave)", () => {
    const { punta: _p, ...resto } = compra(con());
    expect(resto).toEqual(compra());
    const { punta: _v, ...restoVenta } = venta("61250", con());
    expect(restoVenta).toEqual(venta());
  });
  it.each([
    ["COMPRA", () => [compra(), compra(con())]],
    ["VENTA", () => [venta(), venta("61250", con())]],
    ["con una regla de mínimo del plan (se ignora)", () => [compra({}, [reglaFicticia({ nivel: D(987654) })]), compra(con(), [reglaFicticia({ nivel: D(987654) })])]],
    ["sin tarifa", () => [compra({ tarifas: {} }), compra(con({ tarifas: {} }))]],
    ["una punta ancha (50 % del medio)", () => [compra(), compra({ punta: { compra: D("1000"), venta: D("1600"), hora: null } })]],
  ])("la punta NO cambia la decisión, el equilibrio ni los escenarios: %s", (_n, caso) => {
    const [sin, con_] = caso();
    expect(sin!.decision).toBeDefined();
    for (const clave of ["decision", "equilibrio", "escenarios", "dividendo", "venta"] as const) expect(con_![clave]).toEqual(sin![clave]);
  });
  it("una punta inválida (compra mayor que venta) es un error de quien llama, no un resultado", () => {
    expect(() => compra({ punta: { compra: D("1310"), venta: D("1305"), hora: null } })).toThrow(RangeError);
  });
});
