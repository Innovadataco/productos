// `simularEnServidor` entrega además las vigencias del plan (reglaId → vigente desde) que usó la simulación, para el ancla de
// la regla del paquete de SIMULACION: son datos del plan, no de la operación. Sin plan vigente, el mapa va vacío. Dobles.
import { describe, expect, it, vi } from "vitest";

const leerEntradasSimulador = vi.hoisted(() => vi.fn());
const analizarSimulacion = vi.hoisted(() => vi.fn());
const simularOperacion = vi.hoisted(() => vi.fn());
vi.mock("@/operar/pantalla/leer", () => ({ leerEntradasSimulador }));
vi.mock("@/operar/pantalla/analisis", () => ({ analizarSimulacion }));
vi.mock("@/operar/simulador/simular", () => ({ simularOperacion }));

import { simularEnServidor } from "@/operar/pantalla/simular-servidor";

const regla = (id: string) => ({ id, instrumentoId: "i1", condicion: "NINGUNA", nivel: null, accion: "VENDER", cantidad: null, plazoHasta: null, detalle: "" });
const valor = { operacion: { instrumentoId: "i1", lado: "COMPRAR", cantidad: 1n, precioLimite: 1 }, comisionista: "TRII", saldo: null, precioActual: null };
const entradas = (plan: { vigenteDesde: Date | null } | undefined) => ({
  estado: { posiciones: [], caja: 0, reglas: [regla("r-1"), regla("r-2")] }, contexto: { hoy: new Date(Date.UTC(2027, 2, 17)), ordenes: [], tarifas: {} }, caja: { fechaCorte: null }, ...(plan === undefined ? {} : { plan }),
});

describe("las vigencias del plan", () => {
  it("cada regla del estado lleva el vigente desde del plan que rige (AAAA-MM-DD)", async () => {
    leerEntradasSimulador.mockResolvedValue(entradas({ vigenteDesde: new Date(Date.UTC(2027, 1, 3)) }));
    simularOperacion.mockReturnValue({ ok: false, errores: [] });
    const r = await simularEnServidor({} as never, "u1", valor as never);
    expect([...r.vigencias.entries()]).toEqual([["r-1", "2027-02-03"], ["r-2", "2027-02-03"]]);
  });

  it("sin plan vigente (o sin su fecha): vacío, nunca la fecha de hoy", async () => {
    simularOperacion.mockReturnValue({ ok: false, errores: [] });
    for (const plan of [{ vigenteDesde: null }, undefined]) {
      leerEntradasSimulador.mockResolvedValue(entradas(plan));
      const r = await simularEnServidor({} as never, "u1", valor as never);
      expect(r.vigencias.size).toBe(0);
    }
  });
  void analizarSimulacion;
});
