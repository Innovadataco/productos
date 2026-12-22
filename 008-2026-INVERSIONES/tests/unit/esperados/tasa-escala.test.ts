// INV-SPEC-18 · F3a (ROJO) · la tasa de retención sale del módulo REDONDEADA a 10 decimales (mitad hacia arriba) ANTES de aplicarse (decisión aprobada por
// Fábrica Inv y el Líder): la columna será NUMERIC(12,10) y lo que se guarda tiene que ser idéntico a lo que se calcula, o la segunda corrida vería un «cambio»
// donde no lo hay y escribiría una versión nueva por cada especie en cada corrida. Rojo hoy porque `estimarRetencion` entrega la tasa con 80 dígitos (montos.ts).
// Datos ficticios; las cifras salen de un cálculo aparte (decimal de Python, precisión 80).
import { describe, expect, it } from "vitest";
import { calcularEsperado } from "@/esperados/calculo";
import { claveDeEsperado, planificar, type EsperadoGuardado } from "@/esperados/planificar";
import { aplicarRetencion, estimarRetencion, type EntradaRetencion } from "@/esperados/retencion";
import type { Esperado } from "@/esperados/tipos";
import { D, FICT_A, TENENCIA_100, decreto, dia, entrada, grupo } from "./apoyo";

const entradaDe = (cambios: Partial<EntradaRetencion> = {}): EntradaRetencion => ({
  instrumentoId: FICT_A, monedaDecreto: "COP", fechaPago: dia("2028-03-17"), grupos: [], trmPorFechaDePago: new Map(), retencionPorDefectoPct: null, ...cambios,
});
/** La tasa aprendida de un último pago con ese bruto y ese neto, en pesos. */
const aprendidaDe = (bruto: string, neto: string) =>
  estimarRetencion(entradaDe({ grupos: [grupo({ estado: "RECIBIDO", fechaPago: dia("2028-01-17"), bruto, neto })] }));
const porDefecto = (pct: string) => estimarRetencion(entradaDe({ retencionPorDefectoPct: D(pct) }));

describe("la tasa aprendida sale con 10 decimales, mitad hacia arriba", () => {
  it("1/3 es «0.3333333333» exacto: diez decimales, no ochenta", () => {
    const r = aprendidaDe("3", "2");
    expect([r.origen, r.tasa?.toFixed(), r.tasa?.decimalPlaces(), r.base]).toEqual(["APRENDIDA", "0.3333333333", 10, "BRUTO_MENOS_NETO"]);
  });

  it("2/3 sube el décimo decimal: «0.6666666667»", () => {
    expect(aprendidaDe("3", "1").tasa?.toFixed()).toBe("0.6666666667");
  });

  // Bruto 100.000.000.000 y retención de 12.345.678.905: la tasa es 0,12345678905 EXACTA, con el 5 justo en el undécimo decimal.
  it.each([
    ["…05 exacto (el límite) sube: mitad hacia arriba", "12345678905", "0.1234567891"],
    ["…049999 (por debajo del límite) baja", "12345678904.9999", "0.1234567890"],
    ["…051 (por encima del límite) sube", "12345678905.1", "0.1234567891"],
    ["…06 sube", "12345678906", "0.1234567891"],
    ["…04 baja", "12345678904", "0.1234567890"],
  ])("COP, %s", (_caso, retencion, tasa) => {
    const bruto = D("100000000000");
    const neto = bruto.sub(D(retencion)).toFixed();
    // «0.1234567890» y «0.123456789» son el mismo número: se compara el valor y se fija que no pasa de 10 decimales.
    const r = aprendidaDe(bruto.toFixed(), neto);
    expect(r.tasa?.toFixed(10)).toBe(tasa);
    expect(r.tasa?.decimalPlaces()).toBeLessThanOrEqual(10);
    expect(r.tasa?.eq(D(tasa))).toBe(true);
  });

  it("una tasa que ya cabe en 10 decimales no cambia (8 % sigue siendo 0.08; 0 sigue siendo 0)", () => {
    expect(aprendidaDe("1000.00", "920.00").tasa?.toFixed()).toBe("0.08");
    const cero = aprendidaDe("1000.00", "1000.00");
    expect([cero.origen, cero.tasa?.isZero()]).toEqual(["APRENDIDA", true]);
  });

  it("USD: la tasa (bruto × TRM − neto) / (bruto × TRM) también sale con 10 decimales", () => {
    // 3 USD × TRM 1 = 3 pesos de bruto y neto 2: la tasa es 1/3.
    const r = estimarRetencion(entradaDe({
      monedaDecreto: "USD", trmPorFechaDePago: new Map([["2028-01-17", D("1")]]),
      grupos: [grupo({ estado: "EN_USD", fechaPago: dia("2028-01-17"), brutoUsd: "3", neto: "2" })],
    }));
    expect([r.origen, r.tasa?.toFixed(), r.base]).toEqual(["APRENDIDA", "0.3333333333", "BRUTO_X_TRM_MENOS_NETO"]);
  });
});

describe("la tasa por defecto (pct / 100) también sale con 10 decimales, mitad hacia arriba", () => {
  it.each([
    ["33.3333333333333", "0.3333333333"],
    ["33.333333335", "0.3333333334"],
    ["33.333333334", "0.3333333333"],
  ])("pct %s → POR_DEFECTO con tasa %s", (pct, tasa) => {
    const r = porDefecto(pct);
    expect([r.origen, r.tasa?.toFixed(), r.base]).toEqual(["POR_DEFECTO", tasa, null]);
  });

  it("un pct que ya cabe no cambia: 7 → 0.07 y 12,5 → 0.125", () => {
    expect(porDefecto("7").tasa?.toFixed()).toBe("0.07");
    expect(porDefecto("12.5").tasa?.toFixed()).toBe("0.125");
  });
});

describe("la retención y el neto se calculan con la tasa YA redondeada", () => {
  // Bruto 123.456.789.012,34: con 1/3 exacto la retención sería 41.152.263.004,11; con la tasa de 10 decimales es 41.152.263.000,00.
  const BRUTO = "123456789012.34";
  const tercio = () => aprendidaDe("3", "2");

  it("aplicarRetencion con la tasa del módulo: retención 41152263000.00 y neto 82304526012.34 (no 41152263004.11 / 82304526008.23)", () => {
    const { retencionCop, netoCop } = aplicarRetencion(D(BRUTO), tercio());
    expect([retencionCop?.toFixed(2), netoCop.toFixed(2)]).toEqual(["41152263000.00", "82304526012.34"]);
  });

  it("calcularEsperado de punta a punta: la tasa guardada es de 10 decimales y los montos salen de ELLA", () => {
    const e = calcularEsperado(entrada({ decretos: [decreto({ valorPorAccion: D("1234567890.1234") })], movimientos: TENENCIA_100, retencionEstimada: tercio() }));
    expect([e.brutoCop?.toFixed(2), e.retencionTasa?.toFixed(), e.retencionCop?.toFixed(2), e.netoCop?.toFixed(2)])
      .toEqual([BRUTO, "0.3333333333", "41152263000.00", "82304526012.34"]);
  });
});

describe("idempotencia con la columna NUMERIC(12,10): calcular, releer lo guardado y planificar de nuevo no escribe nada", () => {
  /** Lo que la base devolvería: la tasa a 10 decimales (NUMERIC(12,10)) y los montos a 6 (NUMERIC(24,6)); mismo valor, otra escala. */
  const comoLaBase = (e: Esperado): EsperadoGuardado => {
    const a6 = (m: Esperado["bruto"]) => (m === null ? null : D(m.toFixed(6)));
    return {
      ...e, clave: claveDeEsperado(e), version: 1,
      retencionTasa: e.retencionTasa === null ? null : D(e.retencionTasa.toFixed(10)),
      valorPorAccion: D(e.valorPorAccion.toFixed(6)), bruto: a6(e.bruto), brutoCop: a6(e.brutoCop), retencionCop: a6(e.retencionCop), netoCop: a6(e.netoCop),
    };
  };
  const objetivo = (): Esperado =>
    calcularEsperado(entrada({ decretos: [decreto({ valorPorAccion: D("1234567890.1234") })], movimientos: TENENCIA_100, retencionEstimada: aprendidaDe("3", "2") }));

  it("con la tasa de 1/3: la segunda corrida da sin_cambios y 0 escrituras", () => {
    const e = objetivo();
    const plan = planificar([e], [comoLaBase(e)]);
    expect(plan.escrituras).toEqual([]);
    expect(plan.conteos).toMatchObject({ nuevos: 0, versiones: 0, anulados: 0, sinCambios: 1 });
  });

  it("con la tasa por defecto de 33,3333333333333 %: también 0 escrituras", () => {
    const e = calcularEsperado(entrada({ retencionEstimada: porDefecto("33.3333333333333") }));
    expect(e.retencionTasa?.decimalPlaces()).toBe(10);
    expect(planificar([e], [comoLaBase(e)]).escrituras).toEqual([]);
  });

  it("(control, verde a propósito) si lo guardado difiere en el décimo decimal de la tasa, SÍ hay una versión nueva: la prueba distingue", () => {
    const e = objetivo();
    const otra = { ...comoLaBase(e), retencionTasa: D("0.3333333334") };
    expect(planificar([e], [otra]).escrituras.map((x) => x.tipo)).toEqual(["VERSION"]);
  });
});
