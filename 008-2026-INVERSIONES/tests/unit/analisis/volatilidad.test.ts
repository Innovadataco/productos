// Volatilidad anual de un tramo de la historia propia (HOJA-R): la MISMA fórmula del motor (riesgo-comun.ts, una columna).
// Prueba de igualdad contra el motor, contra una cuenta independiente y los bordes. Puro. Datos inventados.
import { describe, expect, it } from "vitest";
import { analizar } from "@/analisis/analizar";
import { armarHistoriaPropia } from "@/analisis/historia-propia";
import { redondear } from "@/analisis/numeros";
import { ruedasPorMesDe, volatilidadAnual } from "@/analisis/volatilidad";
import { DIAS_300, diasIso, entradasDe, historiaDe, FESTIVOS } from "../operar/hoja/apoyo.ficticio";
import { accion, portafolio, retornosRepetidos, serieDeRetornos } from "./fixtures/portafolio.ficticio";

const CIERRES = serieDeRetornos(DIAS_300, 1237.4, retornosRepetidos(299, 1.3));

describe("volatilidad de un tramo · igualdad con el motor", () => {
  it("la ventana completa de una sola especie da EXACTAMENTE la volatilidad del motor", () => {
    const a = accion("FICTICIA-A", 37, CIERRES);
    const e = entradasDe([a]);
    const { historia } = armarHistoriaPropia(e, a);
    const delMotor = analizar(portafolio([{ id: "FICTICIA-A", cantidad: 37, cierres: CIERRES }], { historia: { noHabiles: FESTIVOS } })).especies[0]!.riesgo;
    if (delMotor.estado !== "CUBIERTA") throw new Error("el motor debía cubrir la especie");
    expect(delMotor.volatilidadAnual).toBeGreaterThan(0.05);
    expect(volatilidadAnual(historia, 0, historia.T)).toBe(delMotor.volatilidadAnual);
  });
});

describe("volatilidad de un tramo · cuenta independiente", () => {
  it("desviación muestral de los retornos × raíz de (12 × ruedas por mes), redondeada", () => {
    const dias = diasIso(DIAS_300.slice(0, 41));
    const retornos = retornosRepetidos(40, 1);
    const h = historiaDe(dias, retornos.map((r) => 1 + r));
    const media = retornos.reduce((s, r) => s + r, 0) / 40;
    const varianza = retornos.reduce((s, r) => s + (r - media) ** 2, 0) / 39;
    const esperada = redondear(Math.sqrt(varianza * 12 * ruedasPorMesDe(dias, 0, 40)));
    expect(volatilidadAnual(h, 0, 40)).toBe(esperada);
  });

  it("un sub-tramo usa solo sus retornos y sus ruedas por mes", () => {
    const dias = diasIso(DIAS_300.slice(0, 61));
    const retornos = [...retornosRepetidos(30, 0.2), ...retornosRepetidos(30, 3)];
    const h = historiaDe(dias, retornos.map((r) => 1 + r));
    // Cuenta a mano, con la base mayor que 0: solo los retornos 30..59 y las ruedas por mes entre dias[30] y dias[60].
    const tramo = retornos.slice(30, 60);
    const media = tramo.reduce((suma, r) => suma + r, 0) / 30;
    const varianza = tramo.reduce((suma, r) => suma + (r - media) ** 2, 0) / 29;
    const meses = (Date.parse(dias[60]!) - Date.parse(dias[30]!)) / 86_400_000 / (365.25 / 12);
    const esperada = redondear(Math.sqrt(varianza * 12 * (30 / meses)));
    expect(volatilidadAnual(h, 30, 60)).toBe(esperada);
    expect(esperada).not.toBe(volatilidadAnual(h, 0, 60));
  });

  it("ruedas por mes: ruedas del tramo sobre los meses entre sus fechas (año juliano / 12)", () => {
    const dias = ["2026-03-02", "2026-03-09", "2026-03-16"];
    expect(ruedasPorMesDe(dias, 0, 2)).toBeCloseTo(2 / (14 / (365.25 / 12)), 12);
  });
});

describe("volatilidad de un tramo · bordes", () => {
  const dias = diasIso(DIAS_300.slice(0, 31));

  it("una serie que no varía tiene volatilidad 0", () => {
    expect(volatilidadAnual(historiaDe(dias, Array(30).fill(1)), 0, 30)).toBe(0);
  });

  it("menos de dos retornos no dan desviación: RangeError", () => {
    const h = historiaDe(dias, Array(30).fill(1.01));
    expect(() => volatilidadAnual(h, 29, 30)).toThrow(RangeError);
    expect(() => volatilidadAnual(h, 5, 5)).toThrow(RangeError);
  });

  it("un tramo fuera de la historia o al revés: RangeError", () => {
    const h = historiaDe(dias, Array(30).fill(1.01));
    expect(() => volatilidadAnual(h, -1, 10)).toThrow(RangeError);
    expect(() => volatilidadAnual(h, 10, 31)).toThrow(RangeError);
    expect(() => volatilidadAnual(h, 10, 5)).toThrow(RangeError);
  });

  it("una historia de más de una columna: RangeError", () => {
    const h = { ...historiaDe(dias, Array(30).fill(1.01)), K: 2 };
    expect(() => volatilidadAnual(h, 0, 30)).toThrow(RangeError);
  });
});
