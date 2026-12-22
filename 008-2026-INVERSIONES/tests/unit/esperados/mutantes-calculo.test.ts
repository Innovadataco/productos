// INV-SPEC-18 · F2b · SOLO PRUEBAS (verdes contra el código actual) que matan mutantes del cálculo: el orden de los decretos repetidos
// (`porVersionDesc`), la precisión de 80 dígitos de montos.ts de punta a punta y las ramas de error de calcularEsperado. Datos ficticios.
import { describe, expect, it } from "vitest";
import { calcularEsperado } from "@/esperados/calculo";
import { estimarRetencion } from "@/esperados/retencion";
import { PROVISIONAL_SIN_TRM, RETENCION_POR_CONFIRMAR } from "@/esperados/textos";
import { D, F, SIN_RETENCION, compra, decreto, entrada, grupo, trmDelDia } from "./apoyo";

describe("decreto repetido: cuál de las vigentes se usa (porVersionDesc)", () => {
  it("con versiones distintas se usa la de MAYOR versión, vengan en el orden que vengan", () => {
    const v1 = decreto({ id: "fict-decreto-v1", version: 1, valorPorAccion: D("10") });
    const v3 = decreto({ id: "fict-decreto-v3", version: 3, valorPorAccion: D("12") });
    const v2 = decreto({ id: "fict-decreto-v2", version: 2, valorPorAccion: D("11") });
    for (const decretos of [[v1, v3, v2], [v3, v2, v1], [v2, v1, v3]]) {
      const r = calcularEsperado(entrada({ decretos }));
      expect([r.estado, r.motivo, r.decretoId, r.decretoVersion]).toEqual(["REVISAR", "DECRETO_REPETIDO", "fict-decreto-v3", 3]);
      expect(r.valorPorAccion.toFixed()).toBe("12");
    }
  });

  it("la versión manda sobre el id: la de mayor versión gana aunque su id sea el mayor en el orden del texto", () => {
    const menorId = decreto({ id: "fict-decreto-a", version: 1 });
    const mayorId = decreto({ id: "fict-decreto-z", version: 2 });
    expect(calcularEsperado(entrada({ decretos: [menorId, mayorId] })).decretoId).toBe("fict-decreto-z");
    expect(calcularEsperado(entrada({ decretos: [mayorId, menorId] })).decretoId).toBe("fict-decreto-z");
  });

  it("a IGUAL versión se usa la de MENOR id, vengan en el orden que vengan", () => {
    const a = decreto({ id: "fict-decreto-a", version: 2 });
    const b = decreto({ id: "fict-decreto-b", version: 2 });
    expect(calcularEsperado(entrada({ decretos: [a, b] })).decretoId).toBe("fict-decreto-a");
    expect(calcularEsperado(entrada({ decretos: [b, a] })).decretoId).toBe("fict-decreto-a");
    expect(calcularEsperado(entrada({ decretos: [b, a] })).decretoVersion).toBe(2);
  });

  it("con la misma versión Y el mismo id (dos filas idénticas) el orden es indiferente: se usa esa versión y queda REVISAR", () => {
    const igual = decreto({ id: "fict-decreto-a", version: 2 });
    const r = calcularEsperado(entrada({ decretos: [igual, { ...igual }] }));
    expect([r.estado, r.motivo, r.decretoId, r.decretoVersion]).toEqual(["REVISAR", "DECRETO_REPETIDO", "fict-decreto-a", 2]);
  });

  it("una versión reemplazada (no vigente) no participa aunque tenga la mayor versión: con una sola vigente no hay repetido", () => {
    const vigente = decreto({ id: "fict-decreto-v1", version: 1 });
    const retirada = decreto({ id: "fict-decreto-v9", version: 9, reemplazadoEn: F.exMas1 });
    const r = calcularEsperado(entrada({ decretos: [retirada, vigente] }));
    expect([r.estado, r.motivo, r.decretoId, r.decretoVersion]).toEqual(["ESPERADO", null, "fict-decreto-v1", 1]);
  });

  it("la entrada no se reordena: el arreglo de decretos queda como llegó", () => {
    const decretos = [decreto({ id: "fict-decreto-v1", version: 1 }), decreto({ id: "fict-decreto-v2", version: 2 })];
    calcularEsperado(entrada({ decretos }));
    expect(decretos.map((d) => d.id)).toEqual(["fict-decreto-v1", "fict-decreto-v2"]);
  });
});

describe("ramas de error de calcularEsperado (contrato)", () => {
  const FECHA_INVALIDA = new Date("no es una fecha");
  it.each([
    ["hoy", () => entrada({ hoy: FECHA_INVALIDA })],
    ["fechaEx del decreto", () => entrada({ decretos: [decreto({ fechaEx: FECHA_INVALIDA })] })],
    ["fechaPago del decreto", () => entrada({ decretos: [decreto({ fechaPago: FECHA_INVALIDA })] })],
    ["fechaAnuncio del decreto", () => entrada({ decretos: [decreto({ fechaAnuncio: FECHA_INVALIDA })] })],
    ["fechaEx de una versión no vigente", () => entrada({ decretos: [decreto(), decreto({ id: "fict-decreto-0", fechaEx: FECHA_INVALIDA, reemplazadoEn: F.ex })] })],
  ])("fecha inválida en %s: RangeError con mensaje fijo", (_campo, armar) => {
    expect(() => calcularEsperado(armar())).toThrow(RangeError);
    expect(() => calcularEsperado(armar())).toThrow("Fecha inválida en la entrada del cálculo.");
  });

  it("sin ningún decreto: RangeError «Ningún decreto vigente…»", () => {
    expect(() => calcularEsperado(entrada({ decretos: [] }))).toThrow(RangeError);
    expect(() => calcularEsperado(entrada({ decretos: [] }))).toThrow("Ningún decreto vigente para calcular el esperado.");
  });

  it("con decretos pero todos reemplazados (ninguno vigente): el mismo RangeError", () => {
    const retirados = [decreto({ reemplazadoEn: F.exMas1 }), decreto({ id: "fict-decreto-2", version: 2, reemplazadoEn: F.exMas1 })];
    expect(() => calcularEsperado(entrada({ decretos: retirados }))).toThrow(RangeError);
    expect(() => calcularEsperado(entrada({ decretos: retirados }))).toThrow("Ningún decreto vigente para calcular el esperado.");
  });

  it("los mensajes de error no llevan valores de la entrada (ni el id ni la especie)", () => {
    const mensajes = [
      () => calcularEsperado(entrada({ hoy: FECHA_INVALIDA })),
      () => calcularEsperado(entrada({ decretos: [] })),
    ].map((f) => { try { f(); return ""; } catch (e) { return (e as Error).message; } });
    for (const m of mensajes) {
      expect(m).not.toMatch(/fict-/);
      expect(m.length).toBeGreaterThan(0);
    }
  });
});

describe("retención SIN_DATO con decreto en USD", () => {
  it("con la TRM del día: bruto en pesos, retención nula, neto = bruto y la etiqueta «sin retención: por confirmar» (sin provisional)", () => {
    const r = calcularEsperado(entrada({ decretos: [decreto({ moneda: "USD", valorPorAccion: D("0.25") })], trm: trmDelDia("4000"), retencionEstimada: SIN_RETENCION }));
    expect([r.estado, r.brutoCop?.toFixed(2), r.retencionCop, r.netoCop?.toFixed(2), r.retencionOrigen, r.retencionTasa, r.provisional]).toEqual(["ESPERADO", "100000.00", null, "100000.00", "SIN_DATO", null, false]);
    expect(r.etiquetas).toEqual([RETENCION_POR_CONFIRMAR]);
  });

  it("sin ninguna TRM: bruto, retención y neto en pesos nulos; provisional y las dos etiquetas, en ese orden", () => {
    const r = calcularEsperado(entrada({ decretos: [decreto({ moneda: "USD", valorPorAccion: D("0.25") })], trm: null, retencionEstimada: SIN_RETENCION }));
    expect([r.estado, r.bruto?.toFixed(), r.brutoCop, r.retencionCop, r.netoCop, r.provisional, r.trmValor, r.trmDesde]).toEqual(["ESPERADO", "25", null, null, null, true, null, null]);
    expect(r.etiquetas).toEqual([PROVISIONAL_SIN_TRM, RETENCION_POR_CONFIRMAR]);
  });
});

describe("precisión de 80 dígitos de punta a punta (montos.ts)", () => {
  // 98765432109876543210 acciones × 123456,123457 por acción: el bruto exacto tiene 32 dígitos significativos (> 20 de Prisma.Decimal).
  const CANTIDAD = 98765432109876543210n;
  const VALOR = D("123456.123457");
  const BRUTO_EXACTO = "12193197379840870507562155.07697";
  const BRUTO_COP = "12193197379840870507562155.08";
  const decretoGrande = decreto({ valorPorAccion: VALOR });
  const tenenciaGrande = [compra(F.compraVieja, CANTIDAD)];

  it("el bruto y el bruto en pesos conservan TODOS los dígitos (texto exacto)", () => {
    const r = calcularEsperado(entrada({ decretos: [decretoGrande], movimientos: tenenciaGrande }));
    expect(r.cantidad).toBe(CANTIDAD);
    expect(r.bruto?.toFixed()).toBe(BRUTO_EXACTO);
    expect(r.brutoCop?.toFixed()).toBe(BRUTO_COP);
  });

  it("con una retención aprendida de 1/3 (tasa de 10 decimales, INV-SPEC-18 F3): la retención y el neto en pesos, a centavos, salen de la tasa YA redondeada y son exactos", () => {
    const tercio = estimarRetencion({
      instrumentoId: decretoGrande.instrumentoId, monedaDecreto: "COP", fechaPago: F.pago, trmPorFechaDePago: new Map(), retencionPorDefectoPct: null,
      grupos: [grupo({ estado: "RECIBIDO", fechaPago: F.exMenos1, bruto: "3", neto: "2" })],
    });
    // Contrato nuevo (F3): la tasa sale redondeada a 10 decimales, mitad hacia arriba (antes: 80 treses). La columna será NUMERIC(12,10).
    expect(tercio.tasa?.toFixed()).toBe("0.3333333333");
    const r = calcularEsperado(entrada({ decretos: [decretoGrande], movimientos: tenenciaGrande, retencionEstimada: tercio }));
    expect([r.brutoCop?.toFixed(2), r.retencionCop?.toFixed(2), r.netoCop?.toFixed(2)]).toEqual([BRUTO_COP, "4064399126207183589859356.01", "8128798253633686917702799.07"]);
  });

  it("en USD, la conversión con la TRM también es exacta: 25 cifras antes de los centavos", () => {
    const usd = decreto({ moneda: "USD", valorPorAccion: VALOR });
    const r = calcularEsperado(entrada({ decretos: [usd], movimientos: tenenciaGrande, trm: trmDelDia("4000.5") }));
    // Valor calculado aparte (decimal de Python, precisión 80): bruto exacto × 4000,5, a centavos mitad hacia arriba.
    expect(r.bruto?.toFixed()).toBe(BRUTO_EXACTO);
    expect(r.brutoCop?.toFixed(2)).toBe("48778886118053402465502401385.42");
  });
});
