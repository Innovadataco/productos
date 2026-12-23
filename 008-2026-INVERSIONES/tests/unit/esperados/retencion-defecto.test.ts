// INV-SPEC-18 · F2a (ROJO) · el parámetro `retencionPorDefectoPct` cuando el ÚLTIMO pago anterior no sirve (decisión de Fábrica Inv). Datos ficticios.
// Regla: si el último pago anterior (el de fecha de pago mayor) es INVÁLIDO (tasa < 0 o ≥ 1, bruto ≤ 0, o USD sin la TRM de su día) y la versión vigente
// del parámetro trae `retencionPorDefectoPct` informado → POR_DEFECTO con esa tasa (pct / 100, base nula). Con el parámetro nulo → SIN_DATO (retención
// nula, neto = bruto). Con un último pago VÁLIDO manda el aprendido (APRENDIDA), aunque haya defecto. NO se salta al pago válido anterior.
// Complementa retencion.test.ts (sin pago previo + defecto → POR_DEFECTO) y retencion-invalida.test.ts (inválido + sin defecto → SIN_DATO); no los repite.
import { describe, expect, it } from "vitest";
import { aplicarRetencion, estimarRetencion, type EntradaRetencion } from "@/esperados/retencion";
import { D, FICT_A, dia, grupo } from "./apoyo";

const SIN_DATO = { origen: "SIN_DATO", tasa: null, base: null } as const;

const entradaDe = (grupos: EntradaRetencion["grupos"], cambios: Partial<EntradaRetencion> = {}): EntradaRetencion => ({
  instrumentoId: FICT_A, monedaDecreto: "COP", fechaPago: dia("2028-03-17"), grupos, trmPorFechaDePago: new Map(), retencionPorDefectoPct: null, ...cambios,
});
const recibido = (fechaPago: string, bruto: string, neto: string) => grupo({ estado: "RECIBIDO", fechaPago: dia(fechaPago), bruto, neto });
const enUsd = (fechaPago: string, brutoUsd: string, neto: string) => grupo({ estado: "EN_USD", fechaPago: dia(fechaPago), brutoUsd, neto });
const entradaUsd = (grupos: EntradaRetencion["grupos"], trms: ReadonlyArray<readonly [string, string]>, defecto: string | null): EntradaRetencion =>
  entradaDe(grupos, { monedaDecreto: "USD", trmPorFechaDePago: new Map(trms.map(([f, v]) => [f, D(v)] as const)), retencionPorDefectoPct: defecto === null ? null : D(defecto) });

const resumen = (r: ReturnType<typeof estimarRetencion>) => [r.origen, r.tasa?.toFixed(4) ?? null, r.base];
const POR_DEFECTO_7 = ["POR_DEFECTO", "0.0700", null];

// Un pago válido y viejo (tasa ≈ 0,0791), para demostrar que NO se salta hacia él ni se prefiere el defecto cuando el último es válido.
const VALIDO_VIEJO_COP = recibido("2027-12-17", "1370.40", "1261.97");
const VALIDO_VIEJO_USD = enUsd("2027-12-17", "37.50", "131000.00");
const TRM_VIEJA = [["2027-12-17", "3875.20"]] as const;

describe("el último pago anterior es inválido y el parámetro está informado → POR_DEFECTO", () => {
  it("(a) tasa negativa (neto mayor que el bruto) con defecto 7 → POR_DEFECTO con tasa 0,07", () => {
    const r = estimarRetencion(entradaDe([recibido("2028-01-17", "1370.40", "1426.35")], { retencionPorDefectoPct: D("7") }));
    expect(resumen(r)).toEqual(POR_DEFECTO_7);
  });

  it("(a) el neto del esperado es bruto − redondeo(bruto × defecto): 812,35 × 0,07 = 56,8645 → 56,86 y neto 755,49", () => {
    const r = estimarRetencion(entradaDe([recibido("2028-01-17", "1370.40", "1426.35")], { retencionPorDefectoPct: D("7") }));
    const { retencionCop, netoCop } = aplicarRetencion(D("812.35"), r);
    expect([retencionCop?.toFixed(2), netoCop.toFixed(2)]).toEqual(["56.86", "755.49"]);
  });

  it("(a) la tasa sale del parámetro, no de un número fijo: defecto 12,5 → 0,1250", () => {
    const r = estimarRetencion(entradaDe([recibido("2028-01-17", "1370.40", "1426.35")], { retencionPorDefectoPct: D("12.5") }));
    expect(resumen(r)).toEqual(["POR_DEFECTO", "0.1250", null]);
  });

  it.each([
    ["neto 0,00 (tasa exactamente 1)", "1370.40", "0.00"],
    ["neto negativo (tasa mayor que 1)", "1370.40", "-35.20"],
    ["bruto 0,00 (tasa no definida)", "0.00", "0.00"],
  ])("(b) COP, %s, con defecto 7 → POR_DEFECTO", (_caso, bruto, neto) => {
    const r = estimarRetencion(entradaDe([recibido("2028-01-17", bruto, neto)], { retencionPorDefectoPct: D("7") }));
    expect(resumen(r)).toEqual(POR_DEFECTO_7);
  });

  it("(c) USD, el último pago sin ninguna TRM (mapa vacío) con defecto 7 → POR_DEFECTO", () => {
    const r = estimarRetencion(entradaUsd([enUsd("2028-01-17", "37.50", "131000.00")], [], "7"));
    expect(resumen(r)).toEqual(POR_DEFECTO_7);
  });

  it("(c) USD, hay TRM de otros días pero no la de ese día, con defecto 7 → POR_DEFECTO (no toma otra TRM)", () => {
    const otrosDias = [["2028-01-16", "3790.40"], ["2028-01-18", "3900.10"], ["2028-03-17", "4010.37"]] as const;
    const r = estimarRetencion(entradaUsd([enUsd("2028-01-17", "37.50", "131000.00")], otrosDias, "7"));
    expect(resumen(r)).toEqual(POR_DEFECTO_7);
  });

  it("(c) USD, tasa negativa con la TRM del día (neto mayor que el bruto en pesos) y defecto 7 → POR_DEFECTO", () => {
    const r = estimarRetencion(entradaUsd([enUsd("2028-01-17", "37.50", "152310.00")], [["2028-01-17", "3875.20"]], "7"));
    expect(resumen(r)).toEqual(POR_DEFECTO_7);
  });
});

describe("(d) el último pago anterior es inválido y el parámetro es nulo → SIN_DATO", () => {
  it("tasa negativa → SIN_DATO, y aplicar deja la retención nula y el neto = bruto", () => {
    const r = estimarRetencion(entradaDe([recibido("2028-01-17", "1370.40", "1426.35")], { retencionPorDefectoPct: null }));
    expect(r).toEqual(SIN_DATO);
    const { retencionCop, netoCop } = aplicarRetencion(D("812.35"), r);
    expect([retencionCop, netoCop.toFixed(2)]).toEqual([null, "812.35"]);
  });

  it("tasa de 1 o más (neto 0,00) → SIN_DATO", () => {
    expect(estimarRetencion(entradaDe([recibido("2028-01-17", "1370.40", "0.00")], { retencionPorDefectoPct: null }))).toEqual(SIN_DATO);
  });

  it("bruto 0,00 → SIN_DATO", () => {
    expect(estimarRetencion(entradaDe([recibido("2028-01-17", "0.00", "0.00")], { retencionPorDefectoPct: null }))).toEqual(SIN_DATO);
  });

  it("USD sin la TRM de su día → SIN_DATO", () => {
    expect(estimarRetencion(entradaUsd([enUsd("2028-01-17", "37.50", "131000.00")], [["2028-01-18", "3900.10"]], null))).toEqual(SIN_DATO);
  });

  it("USD con la TRM del día pero tasa negativa → SIN_DATO", () => {
    expect(estimarRetencion(entradaUsd([enUsd("2028-01-17", "37.50", "152310.00")], [["2028-01-17", "3875.20"]], null))).toEqual(SIN_DATO);
  });
});

describe("(e) el último pago anterior es válido: manda el aprendido aunque haya defecto", () => {
  it("COP: bruto 1.000,00 y neto 920,00 con defecto 7 → APRENDIDA 0,08 (no 0,07)", () => {
    const r = estimarRetencion(entradaDe([recibido("2028-01-17", "1000.00", "920.00")], { retencionPorDefectoPct: D("7") }));
    expect(resumen(r)).toEqual(["APRENDIDA", "0.0800", "BRUTO_MENOS_NETO"]);
  });

  it("COP: tasa 0 exacta (bruto = neto) con defecto 7 → APRENDIDA con tasa 0 (el cero válido no cae al defecto)", () => {
    const r = estimarRetencion(entradaDe([recibido("2028-01-17", "1370.40", "1370.40")], { retencionPorDefectoPct: D("7") }));
    expect([r.origen, r.base, r.tasa?.isZero()]).toEqual(["APRENDIDA", "BRUTO_MENOS_NETO", true]);
  });

  it("USD con la TRM del día: 37,50 × 3.875,20 − 131.000,00 → APRENDIDA 0,0985 con defecto 7", () => {
    const r = estimarRetencion(entradaUsd([VALIDO_VIEJO_USD], TRM_VIEJA, "7"));
    expect(resumen(r)).toEqual(["APRENDIDA", "0.0985", "BRUTO_X_TRM_MENOS_NETO"]);
  });

  it("COP: el último es válido y uno anterior es inválido, con defecto 7 → APRENDIDA del último", () => {
    const r = estimarRetencion(entradaDe([recibido("2027-12-17", "1370.40", "1426.35"), recibido("2028-02-17", "1370.40", "1261.97")], { retencionPorDefectoPct: D("7") }));
    expect(resumen(r)).toEqual(["APRENDIDA", "0.0791", "BRUTO_MENOS_NETO"]);
  });
});

describe("(f) el último pago es inválido y antes hubo uno válido: POR_DEFECTO, no se salta al válido anterior", () => {
  it.each([
    ["neto mayor que el bruto", "1426.35"],
    ["neto 0,00", "0.00"],
    ["neto negativo", "-35.20"],
  ])("COP, último pago con %s, defecto 7 → POR_DEFECTO (no la tasa 0,0791 del anterior)", (_caso, netoInvalido) => {
    const r = estimarRetencion(entradaDe([VALIDO_VIEJO_COP, recibido("2028-02-17", "1370.40", netoInvalido)], { retencionPorDefectoPct: D("7") }));
    expect(resumen(r)).toEqual(POR_DEFECTO_7);
  });

  it("el orden de la lista no cuenta: el último es el de fecha de pago mayor", () => {
    const r = estimarRetencion(entradaDe([recibido("2028-02-17", "1370.40", "1426.35"), VALIDO_VIEJO_COP], { retencionPorDefectoPct: D("7") }));
    expect(resumen(r)).toEqual(POR_DEFECTO_7);
  });

  it("USD, último pago con tasa negativa y antes uno válido, defecto 7 → POR_DEFECTO", () => {
    const r = estimarRetencion(entradaUsd([VALIDO_VIEJO_USD, enUsd("2028-02-17", "37.50", "152310.00")], [...TRM_VIEJA, ["2028-02-17", "3875.20"]], "7"));
    expect(resumen(r)).toEqual(POR_DEFECTO_7);
  });

  it("USD, el último pago sin su TRM y antes uno con TRM válida, defecto 7 → POR_DEFECTO", () => {
    const r = estimarRetencion(entradaUsd([VALIDO_VIEJO_USD, enUsd("2028-02-17", "37.50", "131000.00")], TRM_VIEJA, "7"));
    expect(resumen(r)).toEqual(POR_DEFECTO_7);
  });

  it("los mismos pagos con el parámetro nulo → SIN_DATO (el defecto es lo único que cambia)", () => {
    const r = estimarRetencion(entradaDe([VALIDO_VIEJO_COP, recibido("2028-02-17", "1370.40", "1426.35")], { retencionPorDefectoPct: null }));
    expect(r).toEqual(SIN_DATO);
  });
});
