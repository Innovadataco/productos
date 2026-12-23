// INV-SPEC-18 · F1 (ROJO) · los textos de los movimientos esperados: «Esperado · estimado · no es caja», «provisional: TRM del <fecha>», «retención por
// confirmar» y «retención estimada (bruto − neto del último pago)». Informan; no dan consejo ni recomendación, y la retención estimada nunca se llama
// «retención legal». Un USD sin la TRM del día dice «provisional». Lo mide el mismo detector de lenguaje del motor de análisis (tests/unit/analisis).
import { describe, expect, it } from "vitest";
import { calcularEsperado } from "@/esperados/calculo";
import * as T from "@/esperados/textos";
import { join } from "node:path";
import { SRC, hallarProhibidas, leerZona, prohibidasEnZona } from "../analisis/candados";
import { D, F, aprendida, compra, decreto, dia, entrada, trmAnterior, trmDelDia } from "./apoyo";

describe("los textos exactos", () => {
  it("el título de la sección: «Esperado · estimado · no es caja»", () => {
    expect(T.TITULO_SECCION).toBe("Esperado · estimado · no es caja");
  });

  it("la etiqueta de la retención sin dato: «sin retención: por confirmar»", () => {
    expect(T.RETENCION_POR_CONFIRMAR).toBe("sin retención: por confirmar");
  });

  it("la nota de la retención: «retención estimada (bruto − neto del último pago)» (con el signo menos, U+2212)", () => {
    expect(T.RETENCION_ESTIMADA_NOTA).toBe("retención estimada (bruto − neto del último pago)");
    expect(T.RETENCION_ESTIMADA_NOTA).toContain("\u2212");
  });

  it("la etiqueta provisional lleva la fecha de la TRM: «provisional: TRM del <fecha>»", () => {
    const t = T.etiquetaProvisional(dia("2028-03-15"));
    expect(t).toMatch(/^provisional: TRM del (2028-03-15|15-mar-2028)$/);
  });

  it("sin ninguna TRM también dice «provisional»", () => {
    expect(T.PROVISIONAL_SIN_TRM).toMatch(/^provisional/);
  });
});

describe("sin consejo ni recomendación", () => {
  const todos = (): string[] => [T.TITULO_SECCION, T.RETENCION_POR_CONFIRMAR, T.RETENCION_ESTIMADA_NOTA, T.PROVISIONAL_SIN_TRM, T.etiquetaProvisional(dia("2028-03-15"))];

  it("ningún texto da acciones ni juicios", () => {
    for (const t of todos()) expect(hallarProhibidas(t), t).toEqual([]);
  });

  it("ninguno llama «legal» a la retención estimada", () => {
    for (const t of todos()) expect(t, t).not.toMatch(/legal/i);
  });

  it("ninguno es un texto vacío (el stub de la F1 no pasa)", () => {
    for (const t of todos()) expect(t.trim().length, "texto vacío").toBeGreaterThan(8);
  });

  it("control positivo: el detector muerde un texto de consejo y deja pasar los textos neutros", () => {
    expect(hallarProhibidas("le conviene comprar antes de la ex").length).toBeGreaterThan(0);
    expect(hallarProhibidas("Esperado · estimado · no es caja")).toEqual([]);
  });
});

describe("el módulo entero no da consejo (código, comentarios y textos)", () => {
  it("ningún archivo de src/esperados da acciones ni juicios", () => {
    const zona = leerZona(join(SRC, "esperados"));
    expect([...zona.keys()].length).toBeGreaterThanOrEqual(7);
    expect(prohibidasEnZona(zona)).toEqual([]);
  });

  it("control positivo: un archivo plantado en una copia de la zona la pone en rojo", () => {
    expect(prohibidasEnZona(new Map([["plantado.ts", "// le conviene comprar antes de la ex\n"]]))).toEqual(["plantado.ts:1: conviene", "plantado.ts:1: comprar"]);
  });
});

describe("las etiquetas del cálculo usan esos textos", () => {
  const MOVS = [compra(F.compraVieja, 311n)];
  const enUsd = (cambios: Partial<Parameters<typeof entrada>[0]>) => entrada({ decretos: [decreto({ moneda: "USD", valorPorAccion: D("0.123456") })], movimientos: MOVS, ...cambios });

  it("USD sin la TRM del día: la etiqueta dice «provisional: TRM del …» con la fecha de la TRM usada", () => {
    const e = calcularEsperado(enUsd({ trm: trmAnterior("3950.25", dia("2028-03-15")) }));
    expect(e.etiquetas).toContain(T.etiquetaProvisional(dia("2028-03-15")));
  });

  it("USD sin ninguna TRM: dice «provisional»", () => {
    expect(calcularEsperado(enUsd({ trm: null })).etiquetas).toContain(T.PROVISIONAL_SIN_TRM);
  });

  it("USD con la TRM del día: sin etiqueta de provisional", () => {
    const e = calcularEsperado(enUsd({ trm: trmDelDia("4010.37") }));
    expect(e.etiquetas.join("|")).not.toMatch(/provisional/);
  });

  it("retención SIN_DATO: «sin retención: por confirmar»; con retención aprendida: no", () => {
    expect(calcularEsperado(entrada()).etiquetas).toContain(T.RETENCION_POR_CONFIRMAR);
    expect(calcularEsperado(entrada({ retencionEstimada: aprendida("0.08") })).etiquetas).not.toContain(T.RETENCION_POR_CONFIRMAR);
  });

  it("las etiquetas del cálculo tampoco dan consejo", () => {
    const e = calcularEsperado(enUsd({ trm: trmAnterior("3950.25", dia("2028-03-15")) }));
    for (const t of e.etiquetas) expect(hallarProhibidas(t), t).toEqual([]);
  });
});
