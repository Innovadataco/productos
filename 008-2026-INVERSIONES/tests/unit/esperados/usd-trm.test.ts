// INV-SPEC-18 · F1 (ROJO) · un decreto en USD se convierte a pesos SOLO para los movimientos esperados, con la TRM oficial de la FECHA DE PAGO.
// Bruto en USD = valor × cantidad; a COP con la TRM de la fecha de pago. Sin la TRM de ese día: PROVISIONAL con la última TRM vigente a
// min(fechaPago, hoy) (provisional=true, trmDesde, etiqueta «provisional: TRM del …»). Sin NINGUNA TRM: neto en COP nulo y provisional. En COP: sin TRM
// y provisional=false. Al llegar la TRM del día, el planificador pide una versión nueva con provisional=false. Datos ficticios.
import { describe, expect, it } from "vitest";
import { calcularEsperado } from "@/esperados/calculo";
import { planificar, type EsperadoGuardado } from "@/esperados/planificar";
import { convertirConTrm, fechaDeLecturaTrm } from "@/esperados/trm";
import { D, F, aprendida, compra, decreto, dia, entrada, trmAnterior, trmDelDia } from "./apoyo";

const USD_MOVS = [compra(F.compraVieja, 311n)];
const enUsd = (cambios: Partial<Parameters<typeof entrada>[0]> = {}) =>
  entrada({ decretos: [decreto({ moneda: "USD", valorPorAccion: D("0.123456") })], movimientos: USD_MOVS, ...cambios });

describe("fechaDeLecturaTrm · min(fechaPago, hoy)", () => {
  it("el pago ya pasó: la fecha de pago", () => {
    expect(fechaDeLecturaTrm(dia("2028-03-17"), dia("2028-03-20"))).toEqual(dia("2028-03-17"));
  });
  it("el pago es futuro: hoy (no se pide una TRM que aún no empezó)", () => {
    expect(fechaDeLecturaTrm(dia("2028-03-17"), dia("2028-03-10"))).toEqual(dia("2028-03-10"));
  });
  it("el pago es hoy: hoy", () => {
    expect(fechaDeLecturaTrm(dia("2028-03-17"), dia("2028-03-17"))).toEqual(dia("2028-03-17"));
  });
});

describe("con la TRM del día de pago: definitivo", () => {
  it("0,123456 USD × 311 = 38,394816 USD × 4.010,37 = 153.977,42 COP; provisional=false y sin etiqueta provisional", () => {
    const e = calcularEsperado(enUsd({ trm: trmDelDia("4010.37") }));
    expect(e.estado).toBe("ESPERADO");
    expect([e.bruto?.toFixed(6), e.brutoCop?.toFixed(2), e.netoCop?.toFixed(2)]).toEqual(["38.394816", "153977.42", "153977.42"]);
    expect([e.provisional, e.trmValor?.toFixed(2), e.trmDesde]).toEqual([false, "4010.37", F.pago]);
    expect(e.etiquetas.join("|")).not.toMatch(/provisional/);
  });

  it("la retención aprendida se aplica sobre el bruto ya en pesos: 10 % de 153.977,42 = 15.397,74; neto 138.579,68", () => {
    const e = calcularEsperado(enUsd({ trm: trmDelDia("4010.37"), retencionEstimada: aprendida("0.1", "BRUTO_X_TRM_MENOS_NETO") }));
    expect([e.brutoCop?.toFixed(2), e.retencionCop?.toFixed(2), e.netoCop?.toFixed(2)]).toEqual(["153977.42", "15397.74", "138579.68"]);
  });
});

describe("sin la TRM de ese día: provisional con la última anterior", () => {
  it("usa la TRM anterior (3.950,25 del 15 mar): 151.669,12 COP, provisional=true, con su trmDesde y la etiqueta", () => {
    const e = calcularEsperado(enUsd({ trm: trmAnterior("3950.25", dia("2028-03-15")) }));
    expect([e.brutoCop?.toFixed(2), e.netoCop?.toFixed(2)]).toEqual(["151669.12", "151669.12"]);
    expect([e.provisional, e.trmValor?.toFixed(2), e.trmDesde]).toEqual([true, "3950.25", dia("2028-03-15")]);
    expect(e.etiquetas.some((t) => /^provisional: TRM del (2028-03-15|15-mar-2028)$/.test(t))).toBe(true);
  });

  it("un esperado con la TRM del día y otro con la anterior NO dan el mismo contenido (la TRM entra en el cálculo)", () => {
    const delDia = calcularEsperado(enUsd({ trm: trmDelDia("4010.37") }));
    const anterior = calcularEsperado(enUsd({ trm: trmAnterior("3950.25", dia("2028-03-15")) }));
    expect(delDia.brutoCop?.eq(anterior.brutoCop!)).toBe(false);
    expect([delDia.provisional, anterior.provisional]).toEqual([false, true]);
  });
});

describe("sin ninguna TRM", () => {
  it("el neto en COP es nulo (no se inventa una tasa) y queda provisional, con su etiqueta «provisional»", () => {
    const e = calcularEsperado(enUsd({ trm: null, retencionEstimada: aprendida("0.1", "BRUTO_X_TRM_MENOS_NETO") }));
    expect([e.brutoCop, e.retencionCop, e.netoCop]).toEqual([null, null, null]);
    expect([e.trmValor, e.trmDesde, e.provisional]).toEqual([null, null, true]);
    expect(e.bruto?.toFixed(6)).toBe("38.394816");
    expect(e.etiquetas.join("|")).toMatch(/provisional/);
  });
});

describe("un decreto en COP no usa la TRM", () => {
  it("aunque llegue una TRM: trmValor y trmDesde nulos y provisional=false", () => {
    const e = calcularEsperado(entrada({ trm: trmDelDia("4010.37") }));
    expect([e.trmValor, e.trmDesde, e.provisional]).toEqual([null, null, false]);
    expect(e.brutoCop?.toFixed(2)).toBe("1050.00");
  });

  it("sin TRM tampoco es provisional", () => {
    expect(calcularEsperado(entrada({ trm: null })).provisional).toBe(false);
  });
});

describe("convertirConTrm (la pieza pura)", () => {
  it("COP ignora la TRM, redondea a centavos y no es provisional", () => {
    expect(convertirConTrm(D("1050.005"), "COP", trmDelDia("4000"))).toEqual({ brutoCop: D("1050.01"), trmValor: null, trmDesde: null, provisional: false });
  });
  it("USD con la TRM del día: bruto × TRM a centavos (mitad hacia arriba), definitivo", () => {
    const r = convertirConTrm(D("100"), "USD", trmDelDia("4000.5"));
    expect([r.brutoCop?.toFixed(2), r.provisional]).toEqual(["400050.00", false]);
    expect(convertirConTrm(D("0.1"), "USD", trmDelDia("0.05")).brutoCop?.toFixed(2)).toBe("0.01"); // 0,005 → 0,01
  });
  it("USD con una TRM anterior: provisional; sin TRM: bruto nulo y provisional", () => {
    expect(convertirConTrm(D("100"), "USD", trmAnterior("4000", dia("2028-03-15"))).provisional).toBe(true);
    expect(convertirConTrm(D("100"), "USD", null)).toEqual({ brutoCop: null, trmValor: null, trmDesde: null, provisional: true });
  });
});

describe("al llegar la TRM del día, el planificador pide una versión nueva con provisional=false", () => {
  it("provisional (TRM del 15 mar) → versión 2 con la TRM de la fecha de pago, definitiva; la misma clave", () => {
    const provisional = calcularEsperado(enUsd({ trm: trmAnterior("3950.25", dia("2028-03-15")) }));
    const vigente: EsperadoGuardado = { ...provisional, clave: "a".repeat(64), version: 1 };
    const definitivo = calcularEsperado(enUsd({ trm: trmDelDia("4010.37") }));
    const plan = planificar([definitivo], [vigente]);
    expect(plan.escrituras).toHaveLength(1);
    const [w] = plan.escrituras;
    expect([w!.tipo, w!.version, w!.retira, w!.clave]).toEqual(["VERSION", 2, 1, vigente.clave]);
    expect([w!.esperado.provisional, w!.esperado.trmDesde, w!.esperado.brutoCop?.toFixed(2)]).toEqual([false, F.pago, "153977.42"]);
  });

  it("sin cambios de TRM (la misma provisional de ayer) no escribe nada", () => {
    const provisional = calcularEsperado(enUsd({ trm: trmAnterior("3950.25", dia("2028-03-15")) }));
    const plan = planificar([provisional], [{ ...provisional, clave: "a".repeat(64), version: 1 }]);
    expect(plan.escrituras).toEqual([]);
    expect(plan.conteos.sinCambios).toBe(1);
  });
});
