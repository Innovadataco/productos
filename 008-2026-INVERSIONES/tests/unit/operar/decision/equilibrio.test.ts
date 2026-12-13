// El precio de equilibrio con la comisión de ida y vuelta (frente R, S1). Oráculo: desgloseConTarifa. Datos FICTICIOS (2027).
// Los valores literales salen de una cuenta aparte con Decimal de Python (recorrido tick a tick), no del código.
// El paso del precio es el tick inferido de la historia (src/bolsa/tick.ts): de 5 hasta < 5.000, de 10 hasta < 10.000, de 20 desde ahí.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { ErrorEquilibrio, equilibrioDeCompra, resultadoDeVenta, type TarifasDeLosDosLados } from "@/operar/decision/equilibrio";
import { desgloseConTarifa } from "@/operar/simulador/tarifa";
import type { TarifaSimulada } from "@/operar/simulador/tipos";
import { tarifa, tarifaSimple } from "../tarifa/apoyo/tarifa.ficticio";

const D = (v: string | number): Prisma.Decimal => new Prisma.Decimal(v);
export const dosLados = (t: TarifaSimulada): TarifasDeLosDosLados => ({ COMPRA: { ...t, lado: "COMPRA" }, VENTA: { ...t, lado: "VENTA" } });
const SIMPLE = dosLados(tarifaSimple());
const CON_MINIMO = dosLados(tarifaSimple("COMPRA", { minimoPorOrden: D("7.13") }));
const COMPLETA = dosLados(tarifa());

const neto = (q: bigint, s: Prisma.Decimal, t: TarifaSimulada): Prisma.Decimal => {
  const v = D(q.toString()).mul(s);
  return v.sub(desgloseConTarifa(v, t).total);
};
// El tick de abajo de un tick, escrito aparte del código (no usa src/bolsa/tick.ts).
const anterior = (p: Prisma.Decimal): Prisma.Decimal => p.sub(p.lte(5000) ? 5 : p.lte(10000) ? 10 : 20);

function calcular(q: bigint, p: string, t: TarifasDeLosDosLados) {
  const r = equilibrioDeCompra({ cantidad: q, precioCompra: D(p) }, t);
  if (r.estado !== "CALCULADO") throw new Error("se esperaba CALCULADO");
  return r;
}
function revisarContraOraculo(q: bigint, p: string, t: TarifasDeLosDosLados): void {
  const r = calcular(q, p, t);
  const valor = D(q.toString()).mul(p);
  const costo = valor.add(desgloseConTarifa(valor, t.COMPRA!).total);
  expect(r.costoEntrada.eq(costo)).toBe(true);
  expect(neto(q, r.precioEquilibrio, t.VENTA!).gte(costo)).toBe(true);
  expect(neto(q, anterior(r.precioEquilibrio), t.VENTA!).lt(costo)).toBe(true);
}

describe("equilibrioDeCompra · valores y bordes", () => {
  it("solo porcentaje: 100 × $ 1.000 → $ 1.010 (el mínimo exacto es 1.006 y sube al tick de 5)", () => {
    const r = calcular(100n, "1000", SIMPLE);
    expect(r.costoEntrada.toFixed()).toBe("100273.1");
    expect(r.comisionCompra.toFixed()).toBe("273.1");
    expect(r.precioEquilibrio.toFixed()).toBe("1010");
    revisarContraOraculo(100n, "1000", SIMPLE);
  });

  it("manda el mínimo por orden en la compra y en la venta: 3 × $ 500 → $ 505", () => {
    const r = calcular(3n, "500", CON_MINIMO);
    expect(r.comisionCompra.toFixed()).toBe("7.13");
    expect(r.costoEntrada.toFixed()).toBe("1507.13");
    expect(r.precioEquilibrio.toFixed()).toBe("505");
    revisarContraOraculo(3n, "500", CON_MINIMO);
  });

  it("fijo, IVA sobre la comisión y otros cargos: 10 × $ 1.400 → $ 1.415", () => {
    const r = calcular(10n, "1400", COMPLETA);
    expect(r.costoEntrada.toFixed()).toBe("14050.4875");
    expect(r.precioEquilibrio.toFixed()).toBe("1415");
    revisarContraOraculo(10n, "1400", COMPLETA);
  });

  it("bajo $ 100 el paso sigue siendo el tick de 5: 1.000 × $ 50,25 → $ 55", () => {
    const r = calcular(1000n, "50.25", SIMPLE);
    expect(r.precioEquilibrio.toFixed()).toBe("55");
    revisarContraOraculo(1000n, "50.25", SIMPLE);
  });

  it("comprar a $ 99,90 con 0,5 %: el equilibrio sube al tick de 5 → $ 105", () => {
    const t = dosLados(tarifaSimple("COMPRA", { porcentaje: D("0.5") }));
    const r = calcular(1000n, "99.9", t);
    expect(r.precioEquilibrio.toFixed()).toBe("105");
    revisarContraOraculo(1000n, "99.9", t);
  });

  it("una acción con la tarifa completa bajo $ 100: $ 20 → $ 45 (la comisión pesa más que el precio)", () => {
    const r = calcular(1n, "20", COMPLETA);
    expect(r.precioEquilibrio.toFixed()).toBe("45");
    revisarContraOraculo(1n, "20", COMPLETA);
  });

  it.each([
    ["< 5.000, paso de 5", "4990", "5020"],
    ["en el borde de 5.000 (paso de 10)", "5000", "5030"],
    ["cruza los 10.000 (paso de 20)", "9990", "10060"],
    ["≥ 10.000, paso de 20", "12345", "12420"],
  ])("rango y borde, %s: 100 × $ %s → $ %s (cuenta aparte, tick a tick)", (_n, p, esperado) => {
    const r = calcular(100n, p, SIMPLE);
    expect(r.precioEquilibrio.toFixed()).toBe(esperado);
    revisarContraOraculo(100n, p, SIMPLE);
  });

  it("el equilibrio de COMPRA queda SIEMPRE por encima o igual del mínimo exacto: sube, nunca baja", () => {
    const r = calcular(100n, "1000", SIMPLE);
    expect(r.precioEquilibrio.gte("1006")).toBe(true);
    expect(neto(100n, D("1006"), SIMPLE.VENTA!).gte(r.costoEntrada)).toBe(true);
    expect(neto(100n, D("1005"), SIMPLE.VENTA!).lt(r.costoEntrada)).toBe(true);
  });

  it("el neto en el equilibrio y su comisión salen del mismo oráculo", () => {
    const r = calcular(100n, "1000", SIMPLE);
    expect(r.netoEnEquilibrio.gte(r.costoEntrada)).toBe(true);
    expect(r.comisionVentaEnEquilibrio.toFixed()).toBe(desgloseConTarifa(D(100).mul(r.precioEquilibrio), SIMPLE.VENTA!).total.toFixed());
  });

  it("usa la tarifa de cada lado: compra y venta distintas", () => {
    const t: TarifasDeLosDosLados = { COMPRA: tarifaSimple("COMPRA", { porcentaje: D("0.1") }), VENTA: tarifaSimple("VENTA", { porcentaje: D("0.9") }) };
    revisarContraOraculo(100n, "1000", t);
    expect(calcular(100n, "1000", t).precioEquilibrio.gt(calcular(100n, "1000", SIMPLE).precioEquilibrio)).toBe(true);
  });

  it("no muta la entrada ni las tarifas", () => {
    const entrada = Object.freeze({ cantidad: 100n, precioCompra: D("1000") });
    const t = Object.freeze({ COMPRA: Object.freeze(tarifa()), VENTA: Object.freeze(tarifa()) });
    expect(() => equilibrioDeCompra(entrada, t)).not.toThrow();
    expect(entrada.precioCompra.toFixed()).toBe("1000");
  });
});

describe("sin tarifa (P8): no se calcula", () => {
  it("falta la de compra, la de venta o las dos: SIN_TARIFA", () => {
    const e = { cantidad: 100n, precioCompra: D("1000") };
    expect(equilibrioDeCompra(e, {})).toEqual({ estado: "SIN_TARIFA" });
    expect(equilibrioDeCompra(e, { COMPRA: SIMPLE.COMPRA })).toEqual({ estado: "SIN_TARIFA" });
    expect(equilibrioDeCompra(e, { VENTA: SIMPLE.VENTA })).toEqual({ estado: "SIN_TARIFA" });
  });
  it("la venta tampoco se calcula sin las dos tarifas", () => {
    const e = { cantidad: 100n, precioVenta: D("1000"), costoDeLotes: D("90000") };
    expect(resultadoDeVenta(e, { VENTA: SIMPLE.VENTA })).toEqual({ estado: "SIN_TARIFA" });
  });
  it("no existe ninguna variante estimada en la API", async () => {
    const api = await import("@/operar/decision/equilibrio");
    expect(Object.keys(api).filter((k) => /estimad/i.test(k))).toEqual([]);
  });
});

describe("bordes de entrada: errores tipados", () => {
  const codigo = (f: () => unknown): string | undefined => {
    try {
      f();
    } catch (e) {
      return e instanceof ErrorEquilibrio ? e.codigo : "OTRO";
    }
    return undefined;
  };
  const eq = (cantidad: unknown, precioCompra: unknown) => () => equilibrioDeCompra({ cantidad, precioCompra } as never, SIMPLE);
  it("cantidad 0, negativa o que no es bigint: CANTIDAD_INVALIDA", () => {
    expect(codigo(eq(0n, D(10)))).toBe("CANTIDAD_INVALIDA");
    expect(codigo(eq(-1n, D(10)))).toBe("CANTIDAD_INVALIDA");
    expect(codigo(eq(5, D(10)))).toBe("CANTIDAD_INVALIDA");
    expect(codigo(eq(undefined, D(10)))).toBe("CANTIDAD_INVALIDA");
  });
  it("precio 0, negativo, NaN, infinito o que no es Decimal: PRECIO_INVALIDO", () => {
    for (const p of [D(0), D(-1), D(NaN), D(Infinity), "10", null, undefined, 10]) expect(codigo(eq(1n, p))).toBe("PRECIO_INVALIDO");
  });
  it("es un RangeError (error de quien llama)", () => {
    expect(() => eq(0n, D(10))()).toThrow(RangeError);
  });
  it("una tarifa que se come todo el valor (100 % o más): TARIFA_INVIABLE", () => {
    const t = dosLados(tarifaSimple("COMPRA", { porcentaje: D("100") }));
    expect(codigo(() => equilibrioDeCompra({ cantidad: 1n, precioCompra: D(10) }, t))).toBe("TARIFA_INVIABLE");
  });
  it("costo de lotes 0 o negativo en una venta: COSTO_INVALIDO", () => {
    const v = (c: Prisma.Decimal) => () => resultadoDeVenta({ cantidad: 1n, precioVenta: D(10), costoDeLotes: c }, SIMPLE);
    expect(codigo(v(D(0)))).toBe("COSTO_INVALIDO");
    expect(codigo(v(D(-5)))).toBe("COSTO_INVALIDO");
  });
});

describe("resultadoDeVenta (P2): las dos cifras juntas", () => {
  it("ganancia realizada primero y recompra que iguala lo recibido neto después", () => {
    const r = resultadoDeVenta({ cantidad: 100n, precioVenta: D("1000"), costoDeLotes: D("90000") }, SIMPLE);
    if (r.estado !== "CALCULADO") throw new Error("se esperaba CALCULADO");
    expect(Object.keys(r).indexOf("gananciaRealizada")).toBeLessThan(Object.keys(r).indexOf("recompra"));
    expect(r.comisionVenta.toFixed()).toBe("273.1");
    expect(r.recibidoNeto.toFixed()).toBe("99726.9");
    expect(r.gananciaRealizada.toFixed()).toBe("9726.9");
    expect(r.recompra?.precioRecompra.toFixed()).toBe("990");
    expect(r.recompra?.costoRecompra.toFixed()).toBe("99270.369");
  });
  it.each([
    ["en el borde de 5.000 (cuenta aparte)", "5000", "4970"],
    ["en el borde de 10.000", "10000", "9940"],
    ["un tick de 10 por encima del borde", "5030", "5000"],
  ])("recompra %s: vender 100 × $ %s recompra a $ %s, hacia abajo y en el tick", (_n, venta, esperado) => {
    const r = resultadoDeVenta({ cantidad: 100n, precioVenta: D(venta), costoDeLotes: D("1000") }, SIMPLE);
    expect(r.estado === "CALCULADO" && r.recompra?.precioRecompra.toFixed()).toBe(esperado);
  });
  it("pérdida realizada: la ganancia es negativa", () => {
    const r = resultadoDeVenta({ cantidad: 100n, precioVenta: D("1000"), costoDeLotes: D("120000") }, SIMPLE);
    expect(r.estado === "CALCULADO" && r.gananciaRealizada.toFixed()).toBe("-20273.1");
  });
  it("con el mínimo por orden: 3 × $ 500 recompra a $ 495", () => {
    const r = resultadoDeVenta({ cantidad: 3n, precioVenta: D("500"), costoDeLotes: D("1400") }, CON_MINIMO);
    expect(r.estado === "CALCULADO" && r.recompra?.precioRecompra.toFixed()).toBe("495");
    expect(r.estado === "CALCULADO" && r.recibidoNeto.toFixed()).toBe("1492.87");
  });
  it("bajo $ 100: 1.000 × $ 50,25 recompra a $ 45 (hacia abajo, al tick de 5)", () => {
    const r = resultadoDeVenta({ cantidad: 1000n, precioVenta: D("50.25"), costoDeLotes: D("40000") }, SIMPLE);
    expect(r.estado === "CALCULADO" && r.recompra?.precioRecompra.toFixed()).toBe("45");
  });
  it("tarifa completa: 10 × $ 1.400 recompra a $ 1.385", () => {
    const r = resultadoDeVenta({ cantidad: 10n, precioVenta: D("1400"), costoDeLotes: D("12000") }, COMPLETA);
    expect(r.estado === "CALCULADO" && r.recompra?.precioRecompra.toFixed()).toBe("1385");
  });
  it("si lo recibido no alcanza ni para recomprar en el primer tick ($ 5), la recompra es null", () => {
    const t = dosLados(tarifaSimple("COMPRA", { minimoPorOrden: D("500") }));
    const r = resultadoDeVenta({ cantidad: 1n, precioVenta: D("100"), costoDeLotes: D("50") }, t);
    expect(r.estado === "CALCULADO" && r.recompra).toBe(null);
  });
});
