// R-S4 · escenarios por horizonte y plazo mínimo (src/operar/decision/plazo.ts). Puro. Datos inventados, 2027.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { IMPUESTOS_POR_CONFIRMAR, type EfectoConDecreto, type EfectoDelDividendo } from "@/operar/decision/dividendo";
import { escenariosDe, plazoMinimo, sumarMeses } from "@/operar/decision/plazo";
import type { DecisionProbabilidad } from "@/operar/decision/probabilidad";

const D = (v: string | number) => new Prisma.Decimal(v);
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const ORDEN = dia("2027-06-09");

const decision = (medianas: readonly [number, number, number, number]): DecisionProbabilidad => ({
  estado: "OK", referencia: 1000,
  horizontes: [1, 3, 6, 12].map((mes, i) => ({
    mes, probabilidad: 0.5, ganancia: { mediana: D(medianas[i]!), p5: D(medianas[i]! - 300), p95: D(medianas[i]! + 300) }, abanico: { p5: 1, p50: 1, p95: 1 },
  })),
});
const dividendo = (c: Partial<EfectoConDecreto> = {}): EfectoDelDividendo => ({
  tipo: "CON_DECRETO", fechaEx: dia("2027-06-16"), fechaPago: dia("2027-06-23"), valorPorAccion: D("2.5"), decretos: [], cobra: "CUMPLE",
  bruto: D(250), equilibrioConDividendo: null, brutoQueDejaDeCobrar: null, brutoQuePodriaDejarDeCobrar: null, diasHabilesALaEx: 5,
  exEnDiaNoHabil: false, calendarioCubreLaEx: true, impuestos: IMPUESTOS_POR_CONFIRMAR, otrasCuotas: [], enUsd: [], ...c,
});
const SIN: EfectoDelDividendo = { tipo: "SIN_DECRETO" };
const esc = (d: DecisionProbabilidad | null, div: EfectoDelDividendo = SIN, lado: "COMPRAR" | "VENDER" = "COMPRAR") => escenariosDe(d, div, lado, ORDEN);
const plazo = (medianas: readonly [number, number, number, number], div: EfectoDelDividendo = SIN, lado: "COMPRAR" | "VENDER" = "COMPRAR") =>
  plazoMinimo(esc(decision(medianas), div, lado), lado);

describe("sumarMeses · la fecha de la orden más los meses, sin inventar fechas", () => {
  it.each([
    ["2027-06-09", 1, "2027-07-09"], ["2027-06-09", 3, "2027-09-09"], ["2027-06-09", 6, "2027-12-09"], ["2027-06-09", 12, "2028-06-09"],
    ["2027-12-15", 1, "2028-01-15"], ["2027-12-15", 3, "2028-03-15"],
  ])("%s + %i m = %s", (desde, meses, esperado) => {
    expect(iso(sumarMeses(dia(desde), meses))).toBe(esperado);
  });
  it("el día 31 cae en el último día del mes más corto (y en año bisiesto)", () => {
    expect(iso(sumarMeses(dia("2027-08-31"), 1))).toBe("2027-09-30");
    expect(iso(sumarMeses(dia("2027-08-31"), 6))).toBe("2028-02-29");
    expect(iso(sumarMeses(dia("2026-08-31"), 6))).toBe("2027-02-28");
  });
  it("no cambia la fecha que recibe y devuelve medianoche UTC", () => {
    const f = dia("2027-06-09");
    const r = sumarMeses(f, 3);
    expect(iso(f)).toBe("2027-06-09");
    expect(r.toISOString().endsWith("T00:00:00.000Z")).toBe(true);
  });
});

describe("escenariosDe · por horizonte, con el escenario malo (p5)", () => {
  it("sin decisión (sin tarifa) o con historia corta o sin cierres: null, ninguna cifra", () => {
    expect(esc(null)).toBeNull();
    expect(esc({ estado: "HISTORIA_CORTA", dias: 30 })).toBeNull();
    expect(esc({ estado: "SIN_CIERRES" })).toBeNull();
  });
  it("trae 1, 3, 6 y 12 meses con su fecha, la mediana y el p5 de la ganancia neta", () => {
    const e = esc(decision([-100, -10, 50, 500]))!;
    expect(e.map((x) => x.mes)).toEqual([1, 3, 6, 12]);
    expect(e.map((x) => iso(x.fecha))).toEqual(["2027-07-09", "2027-09-09", "2027-12-09", "2028-06-09"]);
    expect(e.map((x) => x.gananciaMediana.toFixed())).toEqual(["-100", "-10", "50", "500"]);
    expect(e.map((x) => x.gananciaP5.toFixed())).toEqual(["-400", "-310", "-250", "200"]);
  });
  it("sin dividendo, el dividendo es 0 y la mediana con dividendo es la misma", () => {
    const e = esc(decision([-100, -10, 50, 500]))!;
    expect(e.every((x) => x.dividendo.eq(0))).toBe(true);
    expect(e.map((x) => x.gananciaMedianaConDividendo.toFixed())).toEqual(["-100", "-10", "50", "500"]);
  });
  it("COMPRA que cobra: suma el bruto desde el horizonte en que la ex ya cayó (ex 2027-08-01: no al mes, sí desde los 3 m)", () => {
    const e = esc(decision([-100, -10, 50, 500]), dividendo({ fechaEx: dia("2027-08-01") }))!;
    expect(e.map((x) => x.dividendo.toFixed())).toEqual(["0", "250", "250", "250"]);
    expect(e.map((x) => x.gananciaMedianaConDividendo.toFixed())).toEqual(["-100", "240", "300", "750"]);
  });
  it("el p5 NO suma el dividendo (el escenario malo no cuenta con él)", () => {
    const e = esc(decision([-100, -10, 50, 500]), dividendo())!;
    expect(e.map((x) => x.gananciaP5.toFixed())).toEqual(["-400", "-310", "-250", "200"]);
  });
  it("borde: la ex justo en la fecha del horizonte cuenta; un día después, no", () => {
    expect(esc(decision([0, 0, 0, 0]), dividendo({ fechaEx: dia("2027-07-09") }))![0]!.dividendo.toFixed()).toBe("250");
    expect(esc(decision([0, 0, 0, 0]), dividendo({ fechaEx: dia("2027-07-10") }))![0]!.dividendo.toFixed()).toBe("0");
  });
  it("no suma el dividendo si no es seguro: NO_CUMPLE, POR_VERIFICAR, calendario sin cubrir o sin decreto", () => {
    for (const div of [dividendo({ cobra: "NO_CUMPLE" }), dividendo({ cobra: "POR_VERIFICAR" }), dividendo({ calendarioCubreLaEx: false }), SIN]) {
      expect(esc(decision([0, 0, 0, 0]), div)!.every((x) => x.dividendo.eq(0))).toBe(true);
    }
  });
  it("en una VENTA el dividendo no se suma, pero los escenarios sí salen", () => {
    const e = esc(decision([-100, -10, 50, 500]), dividendo(), "VENDER")!;
    expect(e).toHaveLength(4);
    expect(e.every((x) => x.dividendo.eq(0))).toBe(true);
  });
});

describe("plazoMinimo · la primera fecha en que vale la pena", () => {
  it("el primer horizonte con la mediana por encima del equilibrio: 6 m → fecha de la orden + 6 meses", () => {
    expect(plazo([-100, -10, 50, 500])).toEqual({ estado: "FECHA", horizonteMeses: 6, fecha: "2027-12-09" });
  });
  it("si ya vale la pena al mes, es el mes", () => {
    expect(plazo([100, 200, 300, 400])).toEqual({ estado: "FECHA", horizonteMeses: 1, fecha: "2027-07-09" });
  });
  it("solo vale la pena al final: 12 m", () => {
    expect(plazo([-100, -50, -1, 0.01])).toEqual({ estado: "FECHA", horizonteMeses: 12, fecha: "2028-06-09" });
  });
  it("borde: una mediana de exactamente 0 NO supera el equilibrio", () => {
    expect(plazo([0, 0, 0, 0])).toEqual({ estado: "NO_VALE_LA_PENA", hastaMeses: 12 });
  });
  it("ningún horizonte vale la pena: «no vale la pena en 12 m»", () => {
    expect(plazo([-100, -50, -10, -1])).toEqual({ estado: "NO_VALE_LA_PENA", hastaMeses: 12 });
  });
  it("cuenta el dividendo si la ex cae antes: con −100 al mes y 250 de dividendo que ya cayó, vale la pena al mes", () => {
    expect(plazo([-100, -50, -10, -1], dividendo())).toEqual({ estado: "FECHA", horizonteMeses: 1, fecha: "2027-07-09" });
  });
  it("el dividendo que cae después del horizonte no adelanta la fecha (ex 2027-08-01: vale desde los 3 m)", () => {
    expect(plazo([-100, -50, -10, -1], dividendo({ fechaEx: dia("2027-08-01") }))).toEqual({ estado: "FECHA", horizonteMeses: 3, fecha: "2027-09-09" });
  });
  it("dividendo por verificar: no adelanta la fecha", () => {
    expect(plazo([-100, -50, -10, -1], dividendo({ cobra: "POR_VERIFICAR" }))).toEqual({ estado: "NO_VALE_LA_PENA", hastaMeses: 12 });
  });
  it("sin escenarios (datos insuficientes): null, no «no vale la pena»", () => {
    expect(plazoMinimo(null, "COMPRAR")).toBeNull();
  });
  it("una VENTA no tiene plazo: null", () => {
    expect(plazo([100, 200, 300, 400], SIN, "VENDER")).toBeNull();
  });
});
