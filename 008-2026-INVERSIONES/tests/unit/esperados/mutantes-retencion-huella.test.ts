// INV-SPEC-18 · F2b · SOLO PRUEBAS (verdes contra el código actual): los límites del parámetro `retencionPorDefectoPct` ([0, 100) informado; fuera,
// SIN_DATO), un grupo EN_USD sin decretos y la huella con conteos inválidos. Datos ficticios.
import { describe, expect, it } from "vitest";
import { huellaDeRecalculo } from "@/esperados/huella";
import type { ConteosPlan } from "@/esperados/planificar";
import { estimarRetencion, type EntradaRetencion } from "@/esperados/retencion";
import { D, FICT_A, dia, grupo } from "./apoyo";

const entradaDe = (cambios: Partial<EntradaRetencion> = {}): EntradaRetencion => ({
  instrumentoId: FICT_A, monedaDecreto: "COP", fechaPago: dia("2028-03-17"), grupos: [], trmPorFechaDePago: new Map(), retencionPorDefectoPct: null, ...cambios,
});
const conDefecto = (pct: string | null): EntradaRetencion => entradaDe({ retencionPorDefectoPct: pct === null ? null : D(pct) });

describe("límites del parámetro por defecto: [0, 100) es informado; el resto es SIN_DATO", () => {
  // Hoy el código trata el 0 como informado y válido: un parámetro 0 da POR_DEFECTO con tasa 0 (retención de 0,00), no SIN_DATO.
  it.each([
    ["0", "0"], ["0.01", "0.0001"], ["7", "0.07"], ["99", "0.99"], ["99.99", "0.9999"],
  ])("pct %s → POR_DEFECTO con tasa %s y base nula", (pct, tasa) => {
    const r = estimarRetencion(conDefecto(pct));
    expect([r.origen, r.tasa?.toFixed(), r.base]).toEqual(["POR_DEFECTO", tasa, null]);
  });

  it.each([["100"], ["100.00"], ["100.01"], ["250"], ["-0.01"], ["-7"]])("pct %s (fuera de [0, 100)) → SIN_DATO, sin tasa ni base", (pct) => {
    expect(estimarRetencion(conDefecto(pct))).toEqual({ origen: "SIN_DATO", tasa: null, base: null });
  });

  it("pct nulo → SIN_DATO (la v1 no trae el parámetro)", () => {
    expect(estimarRetencion(conDefecto(null))).toEqual({ origen: "SIN_DATO", tasa: null, base: null });
  });

  it("los mismos límites con un último pago inválido (tasa ≥ 1): 99,99 → POR_DEFECTO y 100 → SIN_DATO", () => {
    const invalido = [grupo({ estado: "RECIBIDO", fechaPago: dia("2028-01-17"), bruto: "1000.00", neto: "0.00" })];
    expect(estimarRetencion(entradaDe({ grupos: invalido, retencionPorDefectoPct: D("99.99") })).tasa?.toFixed()).toBe("0.9999");
    expect(estimarRetencion(entradaDe({ grupos: invalido, retencionPorDefectoPct: D("100") })).origen).toBe("SIN_DATO");
  });
});

describe("grupo EN_USD sin decretos (no hay dólares que convertir)", () => {
  const TRMS = new Map([["2028-01-17", D("4000")]]);
  const sinDecretos = { ...grupo({ estado: "EN_USD", fechaPago: dia("2028-01-17"), brutoUsd: "50.00", neto: "184000.00" }), decretos: [] };
  const usd = (cambios: Partial<EntradaRetencion>): EntradaRetencion => entradaDe({ monedaDecreto: "USD", trmPorFechaDePago: TRMS, grupos: [sinDecretos], ...cambios });

  it("aunque la TRM del día exista, el pago no sirve: sin defecto → SIN_DATO", () => {
    expect(estimarRetencion(usd({}))).toEqual({ origen: "SIN_DATO", tasa: null, base: null });
  });

  it("con defecto 7 → POR_DEFECTO 0,07 (no se inventa un bruto en pesos)", () => {
    const r = estimarRetencion(usd({ retencionPorDefectoPct: D("7") }));
    expect([r.origen, r.tasa?.toFixed(), r.base]).toEqual(["POR_DEFECTO", "0.07", null]);
  });

  it("con VARIOS decretos los dólares se suman antes de la TRM: 50 + 25 = 75 USD × 4000 = 300000; neto 276000 → 0,08", () => {
    const base = grupo({ estado: "EN_USD", fechaPago: dia("2028-01-17"), brutoUsd: "50.00", neto: "276000.00" });
    const dos = { ...base, decretos: [base.decretos[0]!, { ...base.decretos[0]!, decretoId: "fict-decreto-previo-2", bruto: D("25.00") }] };
    const r = estimarRetencion(usd({ grupos: [dos] }));
    expect([r.origen, r.tasa?.toFixed(4), r.base]).toEqual(["APRENDIDA", "0.0800", "BRUTO_X_TRM_MENOS_NETO"]);
  });
});

describe("huella con conteos inválidos (contrato): RangeError que nombra el campo y no el valor", () => {
  const BUENOS: ConteosPlan = { nuevos: 1, versiones: 2, anulados: 3, sinCambios: 4, provisionales: 5, revisar: 6, intactos: 7 };
  const CAMPOS = [["nuevos", "nuevos"], ["versiones", "versiones"], ["anulados", "anulados"], ["sinCambios", "sin_cambios"], ["provisionales", "provisionales"], ["revisar", "revisar"]] as const;

  it("la huella válida lleva los seis conteos en orden y NO el de intactos", () => {
    expect(huellaDeRecalculo("diario", BUENOS, "OK")).toBe("[esperados] origen=diario nuevos=1 versiones=2 anulados=3 sin_cambios=4 provisionales=5 revisar=6 codigo=OK");
  });

  it("un conteo en cero es válido", () => {
    expect(huellaDeRecalculo("cli", { ...BUENOS, nuevos: 0 }, "OK")).toContain("nuevos=0 ");
  });

  for (const [campo, nombre] of CAMPOS) {
    it.each([[-1], [1.5], [Number.NaN], [Number.POSITIVE_INFINITY], [2 ** 53]])(`${campo} = %s → RangeError «Conteo inválido: ${nombre}.»`, (valor) => {
      expect(() => huellaDeRecalculo("decreto", { ...BUENOS, [campo]: valor }, "OK")).toThrow(RangeError);
      expect(() => huellaDeRecalculo("decreto", { ...BUENOS, [campo]: valor }, "OK")).toThrow(`Conteo inválido: ${nombre}.`);
    });
  }

  it("el mensaje no trae el valor inválido", () => {
    expect(() => huellaDeRecalculo("decreto", { ...BUENOS, revisar: -12345 }, "OK")).not.toThrow(/12345/);
    expect(() => huellaDeRecalculo("decreto", { ...BUENOS, revisar: -12345 }, "OK")).toThrow(RangeError);
  });
});
