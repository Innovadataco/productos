// R3 · la sensibilidad del precio: «a $ X recibe Y», con la comisión real de cada precio (el motor, una llamada por precio).
// La fila del límite es el resultado principal; los otros precios van al TICK más cercano (el salto de precio inferido de la historia,
// src/bolsa/tick.ts: 5 hasta < 5.000, 10 hasta < 10.000, 20 desde ahí), sin repetidos ni de 0 o menos. Datos inventados.
// Los literales salen de una cuenta aparte con Decimal de Python (el tick más cercano de entre todos, empate hacia arriba).
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { sensibilidadDePrecio } from "@/operar/practico/sensibilidad";
import { simularOperacion } from "@/operar/simulador/simular";
import { A, B, CONTEXTO, D, ESTADO, SIN_HISTORIA, exito, operacion } from "../simulador/apoyo/estado.ficticio";
import { tarifa, tarifaSimple } from "../tarifa/apoyo/tarifa.ficticio";

const conTarifa = (lado: "COMPRA" | "VENTA", t = tarifaSimple(lado)) => ({ ...CONTEXTO, tarifas: { [lado]: t } });
const precios = (f: ReturnType<typeof sensibilidadDePrecio>) => f.map((x) => x.precio.toFixed());

describe("sensibilidadDePrecio", () => {
  it("da cinco filas: −2 %, −1 %, el límite, +1 % y +2 %, y los demás precios en el tick más cercano", () => {
    const f = sensibilidadDePrecio(ESTADO, operacion(A, "VENDER", 100n, "4613.27"), conTarifa("VENTA"));
    expect(f.map((x) => x.pct)).toEqual([-2, -1, 0, 1, 2]);
    expect(precios(f)).toEqual(["4520", "4565", "4613.27", "4660", "4705"]);
  });

  it("con un límite chico (11,71) los cuatro precios caen en el tick de 10: queda una fila de 10 y la del límite", () => {
    const f = sensibilidadDePrecio(ESTADO, operacion(B, "COMPRAR", 10n, "11.71"), conTarifa("COMPRA"));
    expect(precios(f)).toEqual(["10", "11.71"]);
    expect(f.map((x) => x.pct)).toEqual([-2, 0]);
  });

  it("cada precio que no es el límite está en la rejilla del tick, en cualquier rango", () => {
    const ticks = (p: Prisma.Decimal): boolean => p.mod(p.lt(5000) ? 5 : p.lt(10000) ? 10 : 20).isZero();
    for (const limite of ["1000", "4613.27", "4999", "5000", "7777", "9999", "10000", "12345"]) {
      const f = sensibilidadDePrecio(ESTADO, operacion(A, "VENDER", 1n, limite), conTarifa("VENTA"));
      expect(f.filter((x) => x.pct !== 0).every((x) => ticks(x.precio)), limite).toBe(true);
      expect(new Set(precios(f)).size).toBe(f.length);
    }
  });

  it("límite de 1.000: −2 %, −1 %, +1 % y +2 % quedan en 980, 990, 1.010 y 1.020 (sin filas repetidas)", () => {
    const f = sensibilidadDePrecio(ESTADO, operacion(A, "VENDER", 1n, "1000"), conTarifa("VENTA"));
    expect(precios(f)).toEqual(["980", "990", "1000", "1010", "1020"]);
  });

  it("límite de 100: ±1 % y ±2 % caen en el tick del límite (100) y se quitan; solo queda la fila del límite", () => {
    const f = sensibilidadDePrecio(ESTADO, operacion(A, "VENDER", 1n, "100"), conTarifa("VENTA"));
    expect(precios(f)).toEqual(["100"]);
    expect(f.map((x) => x.pct)).toEqual([0]);
  });

  it("la fila del límite es igual al resultado principal del motor", () => {
    const op = operacion(A, "VENDER", 100n, "4613.27");
    const principal = exito(simularOperacion(ESTADO, op, conTarifa("VENTA")));
    const limite = sensibilidadDePrecio(ESTADO, op, conTarifa("VENTA")).find((x) => x.pct === 0)!;
    if (!limite.calculo.ok) throw new Error("se esperaba un cálculo");
    expect(limite.precio.eq(op.precioLimite)).toBe(true);
    expect(limite.calculo.valorOrden.eq(principal.valorOrden)).toBe(true);
    expect(limite.calculo.comision!.eq((principal.comision as { valor: Prisma.Decimal }).valor)).toBe(true);
    // Venta: recibe la orden menos la comisión (lo mismo que sube la caja).
    expect(limite.calculo.monto.eq(principal.cajaDespues.sub(principal.cajaAntes))).toBe(true);
  });

  it("en una compra, paga la orden más la comisión (lo mismo que baja la caja)", () => {
    const op = operacion(A, "COMPRAR", 3n, "4613.27");
    const principal = exito(simularOperacion(ESTADO, op, conTarifa("COMPRA")));
    const limite = sensibilidadDePrecio(ESTADO, op, conTarifa("COMPRA")).find((x) => x.pct === 0)!;
    if (!limite.calculo.ok) throw new Error("se esperaba un cálculo");
    expect(limite.calculo.monto.eq(principal.cajaAntes.sub(principal.cajaDespues))).toBe(true);
  });

  it("con una tarifa con mínimo, la comisión queda constante mientras el porcentaje no lo supere", () => {
    const t = tarifaSimple("VENTA", { minimoPorOrden: D("5000") });
    const f = sensibilidadDePrecio(ESTADO, operacion(A, "VENDER", 2n, "4613.27"), conTarifa("VENTA", t));
    const comisiones = f.map((x) => (x.calculo.ok ? x.calculo.comision!.toFixed() : "x"));
    expect(new Set(comisiones).size).toBe(1);
    expect(comisiones[0]).toBe("5000");
  });

  it("lo que recibe o paga crece con el precio (propiedad, varias tarifas y cantidades)", () => {
    for (const cantidad of [1n, 7n, 100n, 1237n]) {
      for (const t of [tarifaSimple("VENTA"), tarifa({ lado: "VENTA" }), tarifaSimple("VENTA", { minimoPorOrden: D("900") })]) {
        const f = sensibilidadDePrecio(ESTADO, operacion(A, "VENDER", cantidad, "4613.27"), conTarifa("VENTA", t));
        const montos = f.map((x) => (x.calculo.ok ? x.calculo.monto : null));
        for (let i = 1; i < montos.length; i += 1) expect(montos[i]!.gt(montos[i - 1]!)).toBe(true);
      }
    }
  });

  it("lo que paga crece con el precio también en una compra, con mínimo por orden", () => {
    for (const cantidad of [1n, 3n, 7n]) {
      for (const t of [tarifaSimple("COMPRA", { minimoPorOrden: D("900") }), tarifa({ lado: "COMPRA" }), tarifaSimple("COMPRA")]) {
        const f = sensibilidadDePrecio(ESTADO, operacion(A, "COMPRAR", cantidad, "4613.27"), conTarifa("COMPRA", t));
        const montos = f.map((x) => (x.calculo.ok ? x.calculo.monto : null));
        expect(montos.every((m) => m !== null)).toBe(true);
        for (let i = 1; i < montos.length; i += 1) expect(montos[i]!.gt(montos[i - 1]!)).toBe(true);
      }
    }
  });

  it("marca COMPRA_SUPERA_CAJA solo en los precios donde la compra pasa de la caja", () => {
    // Caja 37.911,47: 8 acciones a 4.613,27 cuestan 36.906,16 (cabe) y a 4.705 (+2 %) cuestan 37.640 (cabe); con 9 no cabe en ninguno.
    const justo = sensibilidadDePrecio(ESTADO, operacion(A, "COMPRAR", 8n, "4700"), conTarifa("COMPRA"));
    const marcas = justo.map((x) => (x.calculo.ok ? x.calculo.superaCaja : null));
    expect(marcas).toEqual([false, false, false, true, true]);
    expect(sensibilidadDePrecio(ESTADO, operacion(A, "COMPRAR", 9n, "4613.27"), conTarifa("COMPRA")).every((x) => x.calculo.ok && x.calculo.superaCaja)).toBe(true);
  });

  it("sin repetidos: con un límite chico los precios redondeados que coinciden se quitan", () => {
    const f = sensibilidadDePrecio(ESTADO, operacion(B, "COMPRAR", 10n, "0.5"), SIN_HISTORIA);
    const p = precios(f);
    expect(new Set(p).size).toBe(p.length);
    expect(p).toContain("0.5");
    expect(f.every((x) => x.precio.gt(0))).toBe(true);
  });

  it("no hay precios de 0 o menos", () => {
    const f = sensibilidadDePrecio(ESTADO, operacion(B, "COMPRAR", 10n, "0.01"), SIN_HISTORIA);
    expect(f.every((x) => x.precio.gt(0))).toBe(true);
    expect(f.some((x) => x.pct === 0)).toBe(true);
  });

  it("sin tarifa ni historia, no hay comisión y el monto es la orden", () => {
    const f = sensibilidadDePrecio(ESTADO, operacion(A, "VENDER", 100n, "4613.27"), SIN_HISTORIA);
    const l = f.find((x) => x.pct === 0)!;
    if (!l.calculo.ok) throw new Error("se esperaba un cálculo");
    expect(l.calculo.comision).toBeNull();
    expect(l.calculo.monto.eq(l.calculo.valorOrden)).toBe(true);
  });

  it("si el motor falla en un precio, esa fila queda «no se calcula» y las demás siguen", () => {
    // Un límite justo bajo el tope de los montos: con +1 % y +2 % la orden se sale de rango.
    const f = sensibilidadDePrecio(ESTADO, operacion(A, "COMPRAR", 1n, "9999999999999"), SIN_HISTORIA);
    expect(f.map((x) => x.pct)).toEqual([-2, -1, 0, 1, 2]);
    expect(f.map((x) => x.calculo.ok)).toEqual([true, true, true, false, false]);
  });

  it("no muta el estado ni la operación", () => {
    const op = operacion(A, "VENDER", 100n, "4613.27");
    const antes = JSON.stringify([ESTADO.caja.toFixed(), op.precioLimite.toFixed()]);
    sensibilidadDePrecio(ESTADO, op, conTarifa("VENTA"));
    expect(JSON.stringify([ESTADO.caja.toFixed(), op.precioLimite.toFixed()])).toBe(antes);
  });
});
