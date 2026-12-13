// Propiedades del equilibrio con 1.000 tarifas FICTICIAS al azar (PRNG con semilla fija, reproducible). Oráculo:
// desgloseConTarifa. Se exige neto(S*) ≥ C y neto(S* − un tick) < C en compra, y el borde de la recompra en venta.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { equilibrioDeCompra, resultadoDeVenta, type TarifasDeLosDosLados } from "@/operar/decision/equilibrio";
import { desgloseConTarifa } from "@/operar/simulador/tarifa";
import type { TarifaSimulada } from "@/operar/simulador/tipos";
import { crearPrng, type Prng } from "@/proyecciones/prng";
import { tarifa } from "../tarifa/apoyo/tarifa.ficticio";

const SEMILLA = 27_011;
const CORRIDAS = 1000;
const D = (v: string | number): Prisma.Decimal => new Prisma.Decimal(v);
const decimales = (prng: Prng, maxEntero: number, dec: number): Prisma.Decimal => D(prng.enteroMenorQue(maxEntero * 10 ** dec)).div(10 ** dec);

interface Caso {
  readonly cantidad: bigint;
  readonly precio: Prisma.Decimal;
  readonly tarifas: TarifasDeLosDosLados;
}

function tarifaAlAzar(prng: Prng, lado: "COMPRA" | "VENTA"): TarifaSimulada {
  const otros = prng.enteroMenorQue(3);
  return tarifa({
    lado,
    porcentaje: decimales(prng, 2, 4).add("0.0001"),
    minimoPorOrden: prng.enteroMenorQue(2) === 0 ? D(0) : decimales(prng, 60, 2),
    fijoPorOrden: prng.enteroMenorQue(2) === 0 ? D(0) : decimales(prng, 10, 2),
    ivaPct: prng.enteroMenorQue(2) === 0 ? D(0) : decimales(prng, 25, 2),
    otrosCargos: Array.from({ length: otros }, (_, i) => ({ nombre: `Cargo ficticio ${i}`, tipo: i % 2 === 0 ? ("PCT" as const) : ("FIJO" as const), valor: i % 2 === 0 ? decimales(prng, 1, 4) : decimales(prng, 5, 2) })),
  });
}

function casoAlAzar(prng: Prng): Caso {
  const bajo = prng.enteroMenorQue(3) === 0;
  const precio = bajo ? decimales(prng, 100, 2).add("0.01") : decimales(prng, 20_000, 2).add(100);
  return { cantidad: BigInt(prng.enteroMenorQue(5000) + 1), precio, tarifas: { COMPRA: tarifaAlAzar(prng, "COMPRA"), VENTA: tarifaAlAzar(prng, "VENTA") } };
}

const casos = (): readonly Caso[] => {
  const prng = crearPrng(SEMILLA);
  return Array.from({ length: CORRIDAS }, () => casoAlAzar(prng));
};
const valor = (q: bigint, p: Prisma.Decimal): Prisma.Decimal => D(q.toString()).mul(p);
const neto = (q: bigint, p: Prisma.Decimal, t: TarifaSimulada): Prisma.Decimal => valor(q, p).sub(desgloseConTarifa(valor(q, p), t).total);
const costoCompra = (q: bigint, p: Prisma.Decimal, t: TarifaSimulada): Prisma.Decimal => valor(q, p).add(desgloseConTarifa(valor(q, p), t).total);
// El tick inferido de la historia, escrito aparte del código (no usa src/bolsa/tick.ts): un tick es múltiplo de 5 bajo 5.000, de 10 hasta
// 10.000 y de 20 desde ahí; el vecino de un tick está a un paso (5, 10 o 20) según el rango del tick.
const anterior = (p: Prisma.Decimal): Prisma.Decimal => p.sub(p.lte(5000) ? 5 : p.lte(10000) ? 10 : 20);
const proximo = (p: Prisma.Decimal): Prisma.Decimal => p.add(p.lt(5000) ? 5 : p.lt(10000) ? 10 : 20);
const enPaso = (p: Prisma.Decimal): boolean => p.gt(0) && p.mod(p.lt(5000) ? 5 : p.lt(10000) ? 10 : 20).isZero();

describe("equilibrio: propiedades con 1.000 tarifas ficticias", () => {
  it("neto(S*) ≥ C, neto(S* − un tick) < C y S* está en el paso", () => {
    const resultados = casos().map((c) => ({ c, r: equilibrioDeCompra({ cantidad: c.cantidad, precioCompra: c.precio }, c.tarifas) }));
    const malos = resultados.flatMap(({ c, r }, k) => {
      if (r.estado !== "CALCULADO") return [`${k}: no calculó`];
      const costo = costoCompra(c.cantidad, c.precio, c.tarifas.COMPRA!);
      const previo = anterior(r.precioEquilibrio);
      const ok = r.costoEntrada.eq(costo) && enPaso(r.precioEquilibrio) && neto(c.cantidad, r.precioEquilibrio, c.tarifas.VENTA!).gte(costo) && (!previo.gt(0) || neto(c.cantidad, previo, c.tarifas.VENTA!).lt(costo));
      return ok ? [] : [`${k}: borde roto`];
    });
    expect(malos).toEqual([]);
  });

  it("la recompra que iguala el neto: cuesta ≤ lo recibido y un paso más cuesta más", () => {
    const malos = casos().flatMap((c, k) => {
      const r = resultadoDeVenta({ cantidad: c.cantidad, precioVenta: c.precio, costoDeLotes: c.precio.mul(c.cantidad.toString()) }, c.tarifas);
      if (r.estado !== "CALCULADO") return [`${k}: no calculó`];
      const recibido = neto(c.cantidad, c.precio, c.tarifas.VENTA!);
      if (r.recompra === null) return costoCompra(c.cantidad, D(5), c.tarifas.COMPRA!).gt(recibido) ? [] : [`${k}: null sin razón`];
      const p = r.recompra.precioRecompra;
      const siguiente = proximo(p);
      const ok = r.recibidoNeto.eq(recibido) && enPaso(p) && costoCompra(c.cantidad, p, c.tarifas.COMPRA!).lte(recibido) && costoCompra(c.cantidad, siguiente, c.tarifas.COMPRA!).gt(recibido);
      return ok ? [] : [`${k}: borde roto`];
    });
    expect(malos).toEqual([]);
  });

  it("la ganancia realizada es neto − costo de lotes, exacta", () => {
    const malos = casos().flatMap((c, k) => {
      const costoDeLotes = c.precio.mul(c.cantidad.toString()).mul("0.9");
      const r = resultadoDeVenta({ cantidad: c.cantidad, precioVenta: c.precio, costoDeLotes }, c.tarifas);
      return r.estado === "CALCULADO" && r.gananciaRealizada.eq(neto(c.cantidad, c.precio, c.tarifas.VENTA!).sub(costoDeLotes)) ? [] : [`${k}`];
    });
    expect(malos).toEqual([]);
  });

  it("monotonía: a más precio de compra, mayor equilibrio (misma tarifa y cantidad)", () => {
    const malos = casos().slice(0, 300).flatMap((c, k) => {
      const a = equilibrioDeCompra({ cantidad: c.cantidad, precioCompra: c.precio }, c.tarifas);
      const b = equilibrioDeCompra({ cantidad: c.cantidad, precioCompra: c.precio.mul(2) }, c.tarifas);
      return a.estado === "CALCULADO" && b.estado === "CALCULADO" && b.precioEquilibrio.gte(a.precioEquilibrio) ? [] : [`${k}`];
    });
    expect(malos).toEqual([]);
  });

  it("la misma semilla da los mismos casos", () => {
    expect(casos().map((c) => c.precio.toFixed())).toEqual(casos().map((c) => c.precio.toFixed()));
  });
});
