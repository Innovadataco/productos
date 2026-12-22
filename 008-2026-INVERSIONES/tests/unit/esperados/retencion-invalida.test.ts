// INV-SPEC-18 · F1b (ROJO) · cuándo una tasa «aprendida» NO se puede usar como retención (decisión de Fábrica Inv). Datos ficticios.
// Regla: la tasa del ÚLTIMO pago anterior es t = (bruto − neto) / bruto. Solo 0 ≤ t < 1 es válida (APRENDIDA; t = 0 sí). Una t < 0 o ≥ 1 NO es retención:
// la TRM que usó el abono puede no ser la de la serie, o el neto puede ser mayor que el bruto. Entonces SIN_DATO (tasa y base nulas; retención nula, neto =
// bruto, «retención por confirmar»): nunca se inventa ni se recorta a 0. Si el ÚLTIMO pago es inválido NO se salta al anterior (la regla es «el último»).
// Un pago en USD sin la TRM de SU día tampoco aprende (ni la última TRM disponible ni una TRM 1). Complementa retencion.test.ts (que no se toca).
import { describe, expect, it } from "vitest";
import { aplicarRetencion, estimarRetencion, type EntradaRetencion } from "@/esperados/retencion";
import { D, FICT_A, dia, grupo } from "./apoyo";

const SIN_DATO = { origen: "SIN_DATO", tasa: null, base: null } as const;

const entradaDe = (grupos: EntradaRetencion["grupos"], cambios: Partial<EntradaRetencion> = {}): EntradaRetencion => ({
  instrumentoId: FICT_A, monedaDecreto: "COP", fechaPago: dia("2028-03-17"), grupos, trmPorFechaDePago: new Map(), retencionPorDefectoPct: null, ...cambios,
});
const recibido = (fechaPago: string, bruto: string, neto: string) => grupo({ estado: "RECIBIDO", fechaPago: dia(fechaPago), bruto, neto });
const enUsd = (fechaPago: string, brutoUsd: string, neto: string) => grupo({ estado: "EN_USD", fechaPago: dia(fechaPago), brutoUsd, neto });
const entradaUsd = (grupos: EntradaRetencion["grupos"], trms: ReadonlyArray<readonly [string, string]>): EntradaRetencion =>
  entradaDe(grupos, { monedaDecreto: "USD", trmPorFechaDePago: new Map(trms.map(([f, v]) => [f, D(v)] as const)) });

// Un pago válido y viejo, para demostrar que NO se salta hacia él.
const VALIDO_VIEJO_COP = recibido("2027-12-17", "1370.40", "1261.97");
const VALIDO_VIEJO_USD = enUsd("2027-12-17", "37.50", "131000.00");

describe("COP: una tasa negativa o ≥ 1 no es retención (SIN_DATO, no se recorta a 0)", () => {
  it.each([
    ["neto mayor que el bruto (tasa negativa)", "1370.40", "1426.35"],
    ["neto 0,00 (tasa exactamente 1)", "1370.40", "0.00"],
    ["neto negativo (tasa mayor que 1)", "1370.40", "-35.20"],
  ])("%s → SIN_DATO", (_caso, bruto, neto) => {
    expect(estimarRetencion(entradaDe([recibido("2028-01-17", bruto, neto)]))).toEqual(SIN_DATO);
  });

  it("la tasa negativa no se recorta a 0: no queda APRENDIDA con tasa 0", () => {
    const r = estimarRetencion(entradaDe([recibido("2028-01-17", "1370.40", "1426.35")]));
    expect(r.origen).not.toBe("APRENDIDA");
    expect(r.tasa).toBeNull();
  });

  it("aplicar el resultado inválido: retención nula y neto = bruto (el cálculo sigue, con «retención por confirmar»)", () => {
    const r = estimarRetencion(entradaDe([recibido("2028-01-17", "1370.40", "1426.35")]));
    const { retencionCop, netoCop } = aplicarRetencion(D("812.35"), r);
    expect(retencionCop).toBeNull();
    expect(netoCop.toFixed(2)).toBe("812.35");
  });

  it("bruto 0,00: la tasa no está definida (no divide entre cero ni da NaN/Infinity) → SIN_DATO", () => {
    expect(estimarRetencion(entradaDe([recibido("2028-01-17", "0.00", "0.00")]))).toEqual(SIN_DATO);
  });
});

describe("COP: los bordes válidos siguen aprendiendo", () => {
  it("tasa 0 exacta (bruto = neto): APRENDIDA con tasa 0 y base bruto − neto (distinta de SIN_DATO)", () => {
    const r = estimarRetencion(entradaDe([recibido("2028-01-17", "1370.40", "1370.40")]));
    expect([r.origen, r.base]).toEqual(["APRENDIDA", "BRUTO_MENOS_NETO"]);
    expect(r.tasa?.isZero()).toBe(true);
  });

  it("tasa 0,9999 (neto de 0,14 sobre 1.370,40, justo bajo 1): APRENDIDA", () => {
    const r = estimarRetencion(entradaDe([recibido("2028-01-17", "1370.40", "0.14")]));
    expect([r.origen, r.tasa?.toFixed(4), r.base]).toEqual(["APRENDIDA", "0.9999", "BRUTO_MENOS_NETO"]);
  });

  it("tasa 0,99 exacta: neto = 1 % del bruto → APRENDIDA 0,9900", () => {
    const r = estimarRetencion(entradaDe([recibido("2028-01-17", "1400.00", "14.00")]));
    expect([r.origen, r.tasa?.toFixed(4)]).toEqual(["APRENDIDA", "0.9900"]);
  });
});

describe("el ÚLTIMO pago manda: si es inválido no se salta al anterior", () => {
  it.each([
    ["neto mayor que el bruto", "1426.35"],
    ["neto 0,00", "0.00"],
    ["neto negativo", "-35.20"],
  ])("COP, último pago con %s, y antes uno válido → SIN_DATO (no toma el anterior)", (_caso, netoInvalido) => {
    const r = estimarRetencion(entradaDe([VALIDO_VIEJO_COP, recibido("2028-02-17", "1370.40", netoInvalido)]));
    expect(r).toEqual(SIN_DATO);
  });

  it("el orden de la lista no cuenta: el último es el de fecha de pago mayor", () => {
    const r = estimarRetencion(entradaDe([recibido("2028-02-17", "1370.40", "1426.35"), VALIDO_VIEJO_COP]));
    expect(r).toEqual(SIN_DATO);
  });

  it("control: si el inválido es el MÁS VIEJO y el último es válido, aprende del último", () => {
    const r = estimarRetencion(entradaDe([recibido("2027-12-17", "1370.40", "1426.35"), recibido("2028-02-17", "1370.40", "1261.97")]));
    expect([r.origen, r.tasa?.toFixed(4)]).toEqual(["APRENDIDA", "0.0791"]);
  });

  it("USD, último pago con cálculo negativo, y antes uno válido → SIN_DATO", () => {
    const r = estimarRetencion(entradaUsd(
      [VALIDO_VIEJO_USD, enUsd("2028-02-17", "37.50", "152310.00")],
      [["2027-12-17", "3875.20"], ["2028-02-17", "3875.20"]],
    ));
    expect(r).toEqual(SIN_DATO);
  });

  it("control USD: el pago anterior válido, solo, aprende (bruto × TRM − neto)", () => {
    const r = estimarRetencion(entradaUsd([VALIDO_VIEJO_USD], [["2027-12-17", "3875.20"]]));
    // 37,50 × 3.875,20 = 145.320,00; neto 131.000,00 → 14.320,00 / 145.320,00 = 0,0985
    expect([r.origen, r.tasa?.toFixed(4), r.base]).toEqual(["APRENDIDA", "0.0985", "BRUTO_X_TRM_MENOS_NETO"]);
  });
});

describe("USD: bruto × TRM del pago − neto en COP, con los mismos límites", () => {
  const TRM = [["2028-01-17", "3875.20"]] as const; // 37,50 USD × 3.875,20 = 145.320,00 COP

  it.each([
    ["neto mayor que el bruto en pesos (la TRM del abono no es la de la serie): tasa negativa", "152310.00"],
    ["neto 0,00 (tasa exactamente 1)", "0.00"],
    ["neto negativo (tasa mayor que 1)", "-4120.00"],
  ])("%s → SIN_DATO", (_caso, neto) => {
    expect(estimarRetencion(entradaUsd([enUsd("2028-01-17", "37.50", neto)], TRM))).toEqual(SIN_DATO);
  });

  it("tasa 0 exacta (neto = bruto × TRM): APRENDIDA con tasa 0 y base en dólares × TRM", () => {
    const r = estimarRetencion(entradaUsd([enUsd("2028-01-17", "37.50", "145320.00")], TRM));
    expect([r.origen, r.base]).toEqual(["APRENDIDA", "BRUTO_X_TRM_MENOS_NETO"]);
    expect(r.tasa?.isZero()).toBe(true);
  });

  it("tasa 0,99 (neto = 1 % del bruto en pesos): APRENDIDA", () => {
    const r = estimarRetencion(entradaUsd([enUsd("2028-01-17", "37.50", "1453.20")], TRM));
    expect([r.origen, r.tasa?.toFixed(4)]).toEqual(["APRENDIDA", "0.9900"]);
  });

  it("TRM del día igual a 0: el bruto en pesos es 0 y la tasa no está definida → SIN_DATO (sin dividir entre cero)", () => {
    expect(estimarRetencion(entradaUsd([enUsd("2028-01-17", "37.50", "131000.00")], [["2028-01-17", "0"]]))).toEqual(SIN_DATO);
  });
});

describe("USD: un pago previo sin la TRM de SU día no aprende", () => {
  // Con cualquiera de estas TRM de otros días el pago daría una tasa VÁLIDA (≈ 0,10 y ≈ 0,08): por eso se prueba que no se usan.
  const OTROS_DIAS = [["2028-01-16", "3790.40"], ["2028-01-18", "3900.10"], ["2028-03-17", "4010.37"]] as const;

  it("el mapa de TRM está vacío → SIN_DATO", () => {
    expect(estimarRetencion(entradaUsd([enUsd("2028-01-17", "37.50", "131000.00")], []))).toEqual(SIN_DATO);
  });

  it("hay TRM de otros días (la anterior, la siguiente, la más reciente) pero no la de ese día → SIN_DATO: no toma la última TRM disponible ni otra", () => {
    expect(estimarRetencion(entradaUsd([enUsd("2028-01-17", "37.50", "131000.00")], OTROS_DIAS))).toEqual(SIN_DATO);
  });

  it("no se supone TRM 1: con un neto pequeño que daría una tasa válida si la TRM fuera 1, sigue siendo SIN_DATO", () => {
    // Trampa del control: 40,00 USD × 1 − 34,00 = 6,00 → 0,15 sería «válida» con TRM 1; sin TRM del día no hay tasa.
    expect(estimarRetencion(entradaUsd([enUsd("2028-01-17", "40.00", "34.00")], []))).toEqual(SIN_DATO);
  });

  it("el último pago USD sin su TRM y antes uno con TRM válida → SIN_DATO (la regla del último, también aquí)", () => {
    const r = estimarRetencion(entradaUsd(
      [VALIDO_VIEJO_USD, enUsd("2028-02-17", "37.50", "131000.00")],
      [["2027-12-17", "3875.20"]],
    ));
    expect(r).toEqual(SIN_DATO);
  });

  it("la TRM de otro día NO es la que cuenta aunque el pago sí la tenga en su día: control de que la del día se usa", () => {
    const r = estimarRetencion(entradaUsd([enUsd("2028-01-17", "37.50", "131000.00")], [["2028-01-17", "3875.20"], ["2028-03-17", "4010.37"]]));
    expect([r.origen, r.tasa?.toFixed(4)]).toEqual(["APRENDIDA", "0.0985"]);
  });
});
