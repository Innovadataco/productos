// INV-SPEC-18 · F1 (ROJO) · la retención estimada de un dividendo esperado.
// Tasa aprendida = (bruto − neto) / bruto del ÚLTIMO grupo RECIBIDO en COP de la MISMA especie con fecha de pago ANTERIOR a la del decreto estimado
// (cruce.ts: salta EN_USD, REVISAR y lo demás; no toma un pago posterior ni de otra especie; no distingue ordinario de extraordinario). Sin pago real
// previo: retención nula, origen SIN_DATO, neto = bruto, «retención por confirmar» (nunca un número fijo en el código). Con `retencionPorDefectoPct`
// en la versión vigente del parámetro: POR_DEFECTO. Especie en USD: bruto × TRM del pago − neto en COP. Controles negativos por mutación.
import { describe, expect, it } from "vitest";
import { cruzar, type DecretoCruce, type PagoTrii } from "@/datos-oficiales/decretos/cruce";
import { aplicarRetencion, estimarRetencion, type EntradaRetencion } from "@/esperados/retencion";
import { D, FICT_A, FICT_B, aprendida, dia, grupo, SIN_RETENCION } from "./apoyo";

const entradaDe = (grupos: EntradaRetencion["grupos"], cambios: Partial<EntradaRetencion> = {}): EntradaRetencion => ({
  instrumentoId: FICT_A, monedaDecreto: "COP", fechaPago: dia("2028-03-17"), grupos, trmPorFechaDePago: new Map(), retencionPorDefectoPct: null, ...cambios,
});
const recibido = (fechaPago: string, bruto: string, neto: string, resto: Partial<Parameters<typeof grupo>[0]> = {}) =>
  grupo({ estado: "RECIBIDO", fechaPago: dia(fechaPago), bruto, neto, ...resto });

describe("la tasa aprendida es (bruto − neto) / bruto del último pago", () => {
  it("bruto 1.000,00 y neto 920,00 → tasa 0,08, APRENDIDA, medida como bruto − neto", () => {
    const r = estimarRetencion(entradaDe([recibido("2028-01-17", "1000.00", "920.00")]));
    expect([r.origen, r.tasa?.toFixed(4), r.base]).toEqual(["APRENDIDA", "0.0800", "BRUTO_MENOS_NETO"]);
  });

  it("otro pago: bruto 3.000,00 y neto 2.700,00 → 0,10 (la mutación neto/bruto daría 0,90, y bruto/neto 1,11)", () => {
    const r = estimarRetencion(entradaDe([recibido("2028-01-17", "3000.00", "2700.00")]));
    expect(r.tasa?.toFixed(4)).toBe("0.1000");
  });

  it("de varios pagos anteriores toma el ÚLTIMO (no el primero ni un promedio)", () => {
    const r = estimarRetencion(entradaDe([recibido("2027-10-17", "1000.00", "900.00"), recibido("2028-01-17", "1000.00", "920.00"), recibido("2027-07-17", "1000.00", "850.00")]));
    expect(r.tasa?.toFixed(4)).toBe("0.0800");
  });

  it("no toma un pago POSTERIOR al del decreto estimado, ni uno del mismo día", () => {
    const r = estimarRetencion(entradaDe([recibido("2028-01-17", "1000.00", "920.00"), recibido("2028-04-17", "1000.00", "700.00"), recibido("2028-03-17", "1000.00", "600.00")]));
    expect(r.tasa?.toFixed(4)).toBe("0.0800");
  });

  it("no toma el pago de OTRA especie, aunque sea más reciente", () => {
    const r = estimarRetencion(entradaDe([recibido("2028-01-17", "1000.00", "920.00"), recibido("2028-02-17", "1000.00", "700.00", { instrumentoId: FICT_B })]));
    expect(r.tasa?.toFixed(4)).toBe("0.0800");
  });

  it("solo hay un pago de otra especie: la propia no tiene dato (SIN_DATO)", () => {
    expect(estimarRetencion(entradaDe([recibido("2028-02-17", "1000.00", "700.00", { instrumentoId: FICT_B })])).origen).toBe("SIN_DATO");
  });

  it("salta los grupos EN_USD, REVISAR, PENDIENTE, NO_RECIBIDO y SIN_DECRETO, por recientes que sean", () => {
    const r = estimarRetencion(entradaDe([
      recibido("2028-01-17", "1000.00", "920.00"),
      grupo({ estado: "REVISAR", fechaPago: dia("2028-02-01"), bruto: "1000.00", neto: "500.00" }),
      grupo({ estado: "EN_USD", fechaPago: dia("2028-02-05"), brutoUsd: "50.00", neto: "100000.00" }),
      grupo({ estado: "PENDIENTE", fechaPago: dia("2028-02-10"), bruto: "1000.00", neto: null }),
      grupo({ estado: "NO_RECIBIDO", fechaPago: dia("2028-02-12"), bruto: "1000.00", neto: null }),
      grupo({ estado: "SIN_DECRETO", fechaPago: dia("2028-02-14"), bruto: null, neto: "300.00" }),
    ]));
    expect(r.tasa?.toFixed(4)).toBe("0.0800");
  });

  it("no distingue ordinario de extraordinario: el último pago, de cualquier tipo, es la referencia", () => {
    const r = estimarRetencion(entradaDe([recibido("2028-01-17", "1000.00", "920.00", { tipo: "ORDINARIO" }), recibido("2028-02-17", "1000.00", "880.00", { tipo: "EXTRAORDINARIO" })]));
    expect(r.tasa?.toFixed(4)).toBe("0.1200");
  });

  it("con la salida REAL de cruzar(): un grupo RECIBIDO da su tasa, y uno REVISAR (neto mayor que el bruto) se salta", () => {
    const decretos: DecretoCruce[] = [
      { id: "fict-d1", instrumentoId: FICT_A, tipo: "ORDINARIO", cuota: 1, valorPorAccion: D("100"), moneda: "COP", fechaEx: dia("2028-01-10"), fechaPago: dia("2028-01-17") },
      { id: "fict-d2", instrumentoId: FICT_A, tipo: "ORDINARIO", cuota: 2, valorPorAccion: D("10"), moneda: "COP", fechaEx: dia("2028-02-10"), fechaPago: dia("2028-02-17") },
    ];
    const pagos: PagoTrii[] = [
      { id: "fict-p1", instrumentoId: FICT_A, fechaPago: dia("2028-01-17"), montoNeto: D("9200"), tipo: "ORDINARIO" }, // bruto 10.000 → neto 9.200 → 8 %
      { id: "fict-p2", instrumentoId: FICT_A, fechaPago: dia("2028-02-17"), montoNeto: D("5000"), tipo: "ORDINARIO" }, // bruto 1.000, neto 5.000 → REVISAR
    ];
    const { filas } = cruzar({
      decretos, pagos, movimientos: new Map([[FICT_A, [{ fecha: dia("2027-12-01"), cantidad: 100n }]]]), cubiertoHasta: dia("2028-03-01"), ultimoPagoTrii: dia("2028-02-17"), hoy: dia("2028-03-01"),
    });
    expect(filas.map((f) => f.estado)).toEqual(["RECIBIDO", "REVISAR"]);
    expect(estimarRetencion(entradaDe(filas)).tasa?.toFixed(4)).toBe("0.0800");
  });
});

describe("sin pago real previo", () => {
  it("SIN_DATO: ni tasa ni base, y ningún número fijo en el código", () => {
    const r = estimarRetencion(entradaDe([]));
    expect(r).toEqual({ origen: "SIN_DATO", tasa: null, base: null });
  });

  it("aplicar SIN_DATO: la retención es nula y el neto es el bruto", () => {
    const { retencionCop, netoCop } = aplicarRetencion(D("1050.00"), SIN_RETENCION);
    expect(retencionCop).toBeNull();
    expect(netoCop.toFixed(2)).toBe("1050.00");
  });

  it("el parámetro por defecto de la versión vigente (7 %) → POR_DEFECTO con tasa 0,07", () => {
    const r = estimarRetencion(entradaDe([], { retencionPorDefectoPct: D("7") }));
    expect([r.origen, r.tasa?.toFixed(4), r.base]).toEqual(["POR_DEFECTO", "0.0700", null]);
  });

  it("un pago real previo gana sobre el parámetro por defecto (APRENDIDA)", () => {
    const r = estimarRetencion(entradaDe([recibido("2028-01-17", "1000.00", "920.00")], { retencionPorDefectoPct: D("7") }));
    expect([r.origen, r.tasa?.toFixed(4)]).toEqual(["APRENDIDA", "0.0800"]);
  });

  it("sin dato y sin parámetro (la v1: nulo) no inventa un porcentaje: la tasa es nula", () => {
    expect(estimarRetencion(entradaDe([], { retencionPorDefectoPct: null })).tasa).toBeNull();
  });
});

describe("especie en USD: bruto × TRM del pago − neto en COP", () => {
  const usd = (cambios: Partial<EntradaRetencion> = {}) =>
    entradaDe([grupo({ estado: "EN_USD", fechaPago: dia("2028-01-17"), brutoUsd: "50.00", neto: "168000.00" })], { monedaDecreto: "USD", trmPorFechaDePago: new Map([["2028-01-17", D("4000")]]), ...cambios });

  it("50 USD × TRM 4.000 = 200.000 de bruto; neto 168.000 → retención 32.000 → tasa 0,16, rotulada así", () => {
    const r = estimarRetencion(usd());
    expect([r.origen, r.tasa?.toFixed(4), r.base]).toEqual(["APRENDIDA", "0.1600", "BRUTO_X_TRM_MENOS_NETO"]);
  });

  it("la TRM que cuenta es la del día de ESE pago anterior, no otra", () => {
    const r = estimarRetencion(usd({ trmPorFechaDePago: new Map([["2028-01-17", D("4200")], ["2028-03-17", D("4000")]]) }));
    // 50 × 4.200 = 210.000; neto 168.000 → 42.000 / 210.000 = 0,20
    expect(r.tasa?.toFixed(4)).toBe("0.2000");
  });

  it("una especie en USD no aprende de un grupo RECIBIDO en COP (salta ese grupo)", () => {
    const r = estimarRetencion(usd({ grupos: [recibido("2028-02-17", "1000.00", "500.00"), grupo({ estado: "EN_USD", fechaPago: dia("2028-01-17"), brutoUsd: "50.00", neto: "168000.00" })] }));
    expect(r.tasa?.toFixed(4)).toBe("0.1600");
  });
});

// M1 (code-review F3, 756918429): con `ultimoPagoTrii: null`, un grupo de un decreto en USD SIN pagos sale EN_USD (en pesos saldría PENDIENTE y quedaría fuera). Ese grupo
// no es un pago real (netoRecibido nulo): el «último pago» tiene que ser el último CON pago real, no el último EN_USD.
describe("especie en USD: un grupo EN_USD sin pagos no es un pago real", () => {
  const conPago = grupo({ estado: "EN_USD", fechaPago: dia("2028-01-17"), brutoUsd: "50.00", neto: "168000.00" });
  const sinPago = (fecha: string) => grupo({ estado: "EN_USD", fechaPago: dia(fecha), brutoUsd: "50.00", neto: null });
  const usd = (grupos: EntradaRetencion["grupos"], cambios: Partial<EntradaRetencion> = {}) =>
    entradaDe(grupos, { monedaDecreto: "USD", trmPorFechaDePago: new Map([["2028-01-17", D("4000")], ["2028-02-17", D("4100")]]), ...cambios });

  it("un EN_USD sin pagos POSTERIOR a un pago real anterior no lo tapa: aprende la tasa 0,16 del pago real (BRUTO_X_TRM_MENOS_NETO)", () => {
    const r = estimarRetencion(usd([conPago, sinPago("2028-02-17")]));
    expect([r.origen, r.tasa?.toFixed(4), r.base]).toEqual(["APRENDIDA", "0.1600", "BRUTO_X_TRM_MENOS_NETO"]);
  });

  it("lo mismo con el parámetro por defecto informado: sigue siendo APRENDIDA, no POR_DEFECTO", () => {
    const r = estimarRetencion(usd([sinPago("2028-02-17"), conPago], { retencionPorDefectoPct: D("7") }));
    expect([r.origen, r.tasa?.toFixed(4)]).toEqual(["APRENDIDA", "0.1600"]);
  });

  it("varios EN_USD sin pagos más recientes que el pago real: ninguno lo tapa", () => {
    const r = estimarRetencion(usd([conPago, sinPago("2028-02-17"), sinPago("2028-02-24")]));
    expect(r.tasa?.toFixed(4)).toBe("0.1600");
  });

  it("CONTROL (verde): si solo hay EN_USD sin pagos no hay pago real: SIN_DATO sin parámetro y POR_DEFECTO con él", () => {
    expect(estimarRetencion(usd([sinPago("2028-02-17")])).origen).toBe("SIN_DATO");
    expect(estimarRetencion(usd([sinPago("2028-02-17")], { retencionPorDefectoPct: D("7") })).origen).toBe("POR_DEFECTO");
  });

  it("CONTROL (verde): una tasa inválida del último pago REAL sigue sin saltar al anterior (decidido): cae al parámetro", () => {
    const invalido = grupo({ estado: "EN_USD", fechaPago: dia("2028-02-17"), brutoUsd: "50.00", neto: "999999.00" });
    const r = estimarRetencion(usd([conPago, invalido], { retencionPorDefectoPct: D("7") }));
    expect(r.origen).toBe("POR_DEFECTO");
  });
});

describe("aplicar la retención", () => {
  it("bruto 5.308,87 y tasa 0,08 → retención 424,71 y neto 4.884,16", () => {
    const { retencionCop, netoCop } = aplicarRetencion(D("5308.87"), aprendida("0.08"));
    expect([retencionCop?.toFixed(2), netoCop.toFixed(2)]).toEqual(["424.71", "4884.16"]);
  });

  it("mitad hacia arriba: 1,90 × 0,15 = 0,285 → 0,29", () => {
    expect(aplicarRetencion(D("1.90"), aprendida("0.15")).retencionCop?.toFixed(2)).toBe("0.29");
  });

  it("tasa 0: retención 0,00 y neto igual al bruto (distinto de SIN_DATO, que es nula)", () => {
    const { retencionCop, netoCop } = aplicarRetencion(D("100.00"), aprendida("0"));
    expect([retencionCop?.toFixed(2), netoCop.toFixed(2)]).toEqual(["0.00", "100.00"]);
  });
});
