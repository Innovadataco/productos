// R-S4 · cada sección del resultado lleva su calidad (OK o DATOS_INSUFICIENTES) con su motivo; con datos insuficientes las cifras
// van en null, nunca un número a medias. Datos inventados, 2027.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { IMPUESTOS_POR_CONFIRMAR, type EfectoConDecreto, type EfectoDelDividendo } from "@/operar/decision/dividendo";
import type { EquilibrioCompra } from "@/operar/decision/equilibrio";
import type { EstadoPlan } from "@/operar/decision/plan";
import type { EscenarioHorizonte } from "@/operar/decision/plazo";
import type { DecisionProbabilidad } from "@/operar/decision/probabilidad";
import { seccionDecision, seccionDividendo, seccionEquilibrioCompra, seccionEquilibrioLotes, seccionEscenarios, seccionPlan } from "@/operar/decision/secciones";

const D = (v: string | number) => new Prisma.Decimal(v);
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);

const OK_DECISION: DecisionProbabilidad = {
  estado: "OK", referencia: 1300,
  horizontes: [{ mes: 1, probabilidad: 0.6, ganancia: { mediana: D(10), p5: D(-20), p95: D(40) }, abanico: { p5: 1, p50: 2, p95: 3 } }],
};
const compra: EquilibrioCompra = { cantidad: 10n, costoEntrada: D(1000), comisionCompra: D(3), precioEquilibrio: D(101), netoEnEquilibrio: D(1005), comisionVentaEnEquilibrio: D(5) };
const dividendo = (c: Partial<EfectoConDecreto> = {}): EfectoConDecreto => ({
  tipo: "CON_DECRETO", fechaEx: dia("2027-06-16"), fechaPago: dia("2027-06-23"), valorPorAccion: D("2.5"), decretos: [], cobra: "CUMPLE", bruto: D(250),
  equilibrioConDividendo: D(99), brutoQueDejaDeCobrar: D(250), brutoQuePodriaDejarDeCobrar: D(250), diasHabilesALaEx: 5, exEnDiaNoHabil: false,
  calendarioCubreLaEx: true, impuestos: IMPUESTOS_POR_CONFIRMAR, otrasCuotas: [], enUsd: [], ...c,
});

describe("seccionEquilibrioCompra", () => {
  it("CALCULADO: calidad OK, sin motivo, y las cifras de S1 intactas", () => {
    const s = seccionEquilibrioCompra({ estado: "CALCULADO", ...compra });
    expect(s).toMatchObject({ calidad: "OK", motivo: null, estado: "CALCULADO", precioEquilibrio: compra.precioEquilibrio, costoEntrada: compra.costoEntrada });
  });
  it("SIN_TARIFA: DATOS_INSUFICIENTES con su motivo y todas las cifras en null", () => {
    expect(seccionEquilibrioCompra({ estado: "SIN_TARIFA" })).toEqual({
      calidad: "DATOS_INSUFICIENTES", motivo: "SIN_TARIFA", estado: "SIN_TARIFA", cantidad: null, costoEntrada: null, comisionCompra: null,
      precioEquilibrio: null, netoEnEquilibrio: null, comisionVentaEnEquilibrio: null,
    });
  });
});

describe("seccionEquilibrioLotes (venta)", () => {
  it("con el equilibrio: calidad OK, origen LOTES y el precio", () => {
    expect(seccionEquilibrioLotes(D(1301))).toMatchObject({ calidad: "OK", motivo: null, estado: "CALCULADO", origen: "LOTES", precioEquilibrio: D(1301) });
  });
  it("SIN_TARIFA: DATOS_INSUFICIENTES, precio en null", () => {
    expect(seccionEquilibrioLotes("SIN_TARIFA")).toEqual({ calidad: "DATOS_INSUFICIENTES", motivo: "SIN_TARIFA", estado: "SIN_TARIFA", origen: "LOTES", precioEquilibrio: null });
  });
});

describe("seccionDecision", () => {
  it("OK: calidad OK y los horizontes tal cual", () => {
    expect(seccionDecision(OK_DECISION)).toMatchObject({ calidad: "OK", motivo: null, estado: "OK", referencia: 1300, horizontes: OK_DECISION.estado === "OK" ? OK_DECISION.horizontes : null });
  });
  it("HISTORIA_CORTA: DATOS_INSUFICIENTES con los días; referencia y horizontes en null", () => {
    expect(seccionDecision({ estado: "HISTORIA_CORTA", dias: 30 })).toEqual({ calidad: "DATOS_INSUFICIENTES", motivo: "HISTORIA_CORTA", estado: "HISTORIA_CORTA", dias: 30, referencia: null, horizontes: null });
  });
  it("SIN_CIERRES: DATOS_INSUFICIENTES, referencia y horizontes en null", () => {
    expect(seccionDecision({ estado: "SIN_CIERRES" })).toEqual({ calidad: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES", estado: "SIN_CIERRES", referencia: null, horizontes: null });
  });
  it("null (sin tarifa, no se calculó): DATOS_INSUFICIENTES por SIN_TARIFA", () => {
    expect(seccionDecision(null)).toEqual({ calidad: "DATOS_INSUFICIENTES", motivo: "SIN_TARIFA", estado: "SIN_TARIFA", referencia: null, horizontes: null });
  });
});

describe("seccionDividendo", () => {
  it("sin decreto: calidad OK (no haber decreto es un hecho)", () => {
    expect(seccionDividendo({ tipo: "SIN_DECRETO" })).toEqual({ calidad: "OK", motivo: null, tipo: "SIN_DECRETO" });
  });
  it("con decreto y el calendario cubierto: calidad OK y las cifras intactas", () => {
    expect(seccionDividendo(dividendo())).toMatchObject({ calidad: "OK", motivo: null, cobra: "CUMPLE", bruto: D(250), equilibrioConDividendo: D(99) });
  });
  it("calendario sin cubrir la ex: DATOS_INSUFICIENTES y ninguna cifra calculada (todas en null), cobra POR_VERIFICAR", () => {
    const s = seccionDividendo(dividendo({ calendarioCubreLaEx: false, cobra: "POR_VERIFICAR" }));
    expect(s).toMatchObject({
      calidad: "DATOS_INSUFICIENTES", motivo: "CALENDARIO_NO_CUBRE_LA_EX", tipo: "CON_DECRETO", cobra: "POR_VERIFICAR",
      bruto: null, equilibrioConDividendo: null, brutoQueDejaDeCobrar: null, brutoQuePodriaDejarDeCobrar: null, diasHabilesALaEx: null,
      valorPorAccion: null, decretos: null, otrasCuotas: null,
    });
  });
  it("aunque llegue un `cobra` firme con el calendario sin cubrir, sale POR_VERIFICAR (no un hecho)", () => {
    expect(seccionDividendo(dividendo({ calendarioCubreLaEx: false, cobra: "CUMPLE" }))).toMatchObject({ cobra: "POR_VERIFICAR" });
  });
  it("rechazada: DATOS_INSUFICIENTES con el motivo de S3", () => {
    const rechazada: EfectoDelDividendo = { tipo: "RECHAZADA", motivo: "FECHA_INVALIDA" };
    expect(seccionDividendo(rechazada)).toEqual({ calidad: "DATOS_INSUFICIENTES", motivo: "FECHA_INVALIDA", tipo: "RECHAZADA" });
  });
});

describe("seccionPlan y seccionEscenarios", () => {
  it("el plan lleva calidad OK y su estado intacto", () => {
    const plan: EstadoPlan = { estado: "SIN_REGLA", minimo: { estado: "SIN_MINIMO" }, nivelesNoAlcanzados: [], contrariasTocadas: [], prohibiciones: [] };
    expect(seccionPlan(plan)).toEqual({ calidad: "OK", motivo: null, ...plan });
  });
  const hz: EscenarioHorizonte[] = [{ mes: 1, fecha: dia("2027-07-09"), gananciaMediana: D(10), gananciaP5: D(-20), dividendo: D(0), gananciaMedianaConDividendo: D(10) }];
  it("escenarios con decisión OK: calidad OK y los horizontes", () => {
    expect(seccionEscenarios(OK_DECISION, hz)).toEqual({ calidad: "OK", motivo: null, horizontes: hz });
  });
  it("escenarios sin decisión: DATOS_INSUFICIENTES con el motivo de la decisión y horizontes null", () => {
    expect(seccionEscenarios(null, null)).toEqual({ calidad: "DATOS_INSUFICIENTES", motivo: "SIN_TARIFA", horizontes: null });
    expect(seccionEscenarios({ estado: "HISTORIA_CORTA", dias: 30 }, null)).toEqual({ calidad: "DATOS_INSUFICIENTES", motivo: "HISTORIA_CORTA", horizontes: null });
    expect(seccionEscenarios({ estado: "SIN_CIERRES" }, null)).toEqual({ calidad: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES", horizontes: null });
  });
});
