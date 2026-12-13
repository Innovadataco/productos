// Señal 6 · tendencia y volatilidad (D-039 §1). Informativa, sin umbral. Rojo primero. Datos FICTICIOS.
import { describe, expect, it } from "vitest";
import { volatilidadAnual } from "@/analisis/volatilidad";
import { senalTendencia, type CierreDelDia } from "@/operar/senales/tendencia";
import type { Historia } from "@/proyecciones/tipos";
import { D } from "./apoyo/tarifas.ficticio";

const DIA_MS = 86_400_000;
const BASE = Date.UTC(2026, 0, 1);
const dia = (i: number): string => new Date(BASE + i * DIA_MS).toISOString().slice(0, 10);
const serie = (n: number, precio: (i: number) => number | string): readonly CierreDelDia[] => Array.from({ length: n }, (_, i) => ({ dia: dia(i), precio: D(precio(i)) }));

describe("señal 6 · el borde de la historia: 249 y 250 cierres", () => {
  it("249 cierres: SIN_DATO HISTORIA_INSUFICIENTE", () => {
    const s = senalTendencia({ cierres: serie(249, () => 100) });
    expect(s).toMatchObject({ clave: "tendencia", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "HISTORIA_INSUFICIENTE" });
  });
  it("250 cierres: INFORMATIVA con valor", () => {
    const s = senalTendencia({ cierres: serie(250, () => 100) });
    expect(s).toMatchObject({ estado: "INFORMATIVA", color: "NEUTRO", umbral: null, motivoSinDato: null });
    expect(s.valor).not.toBeNull();
  });
  it("sin cierres y con 2 cierres: SIN_DATO", () => {
    expect(senalTendencia({ cierres: [] }).estado).toBe("SIN_DATO");
    expect(senalTendencia({ cierres: serie(2, () => 100) }).motivoSinDato).toBe("HISTORIA_INSUFICIENTE");
  });
});

describe("señal 6 · medias de 50 y 200 días", () => {
  it("sube: los últimos 50 a 120 y los 150 anteriores a 100 -> media50 120, media200 105", () => {
    const s = senalTendencia({ cierres: serie(250, (i) => (i >= 200 ? 120 : 100)) });
    expect(s.valor).toMatchObject({ tendencia: "SUBE", media50: "120", media200: "105" });
    expect(D(s.valor!.diferenciaPct).toDecimalPlaces(4).toString()).toBe("14.2857");
  });
  it("baja: los últimos 50 a 80 -> media200 = 95", () => {
    const s = senalTendencia({ cierres: serie(250, (i) => (i >= 200 ? 80 : 100)) });
    expect(s.valor).toMatchObject({ tendencia: "BAJA", media50: "80", media200: "95" });
  });
  it("igual: serie plana", () => {
    const s = senalTendencia({ cierres: serie(260, () => 100) });
    expect(s.valor).toMatchObject({ tendencia: "IGUAL", media50: "100", media200: "100", diferenciaPct: "0" });
  });
  it("con más de 250 cierres, las medias miran solo los últimos 50 y 200", () => {
    const s = senalTendencia({ cierres: serie(400, (i) => (i < 150 ? 1 : i >= 350 ? 120 : 100)) });
    expect(s.valor).toMatchObject({ media50: "120", media200: "105" });
  });
  it("la media es exacta en Decimal (sin float)", () => {
    const s = senalTendencia({ cierres: serie(250, (i) => (i === 249 ? "100.1" : "100")) });
    expect(s.valor!.media50).toBe("100.002");
  });
});

describe("señal 6 · volatilidad del mes", () => {
  it("serie plana: 0", () => {
    expect(senalTendencia({ cierres: serie(250, () => 100) }).valor!.volatilidadMensualPct).toBe("0");
  });
  it("es la σ anual de volatilidad.ts dividida por √12, en %", () => {
    const cierres = serie(300, (i) => 100 + 5 * Math.sin(i / 3) + (i % 7));
    const h: Historia = {
      dias: cierres.map((c) => c.dia),
      T: cierres.length - 1,
      K: 1,
      factores: Float64Array.from(cierres.slice(1).map((c, t) => Number(c.precio.div(cierres[t]!.precio).toString()))),
      rendimientos: new Float64Array(cierres.length - 1),
      ruedasPorMes: 0,
    };
    const anual = volatilidadAnual(h, 0, h.T);
    expect(anual).toBeGreaterThan(0);
    const s = senalTendencia({ cierres });
    expect(Number(s.valor!.volatilidadMensualPct)).toBeCloseTo((anual / Math.sqrt(12)) * 100, 3);
  });
  it("valor fijo escrito a mano: 250 cierres alternando 100 y 110 dan 52,7681 % al mes", () => {
    // Retornos diarios: 100 -> 110 = +0,1 (125 veces) y 110 -> 100 = -1/11 (124 veces); son 249 retornos.
    // Media m = (125 x 0,1 - 124/11) / 249 = 0,0049288.
    // Σr² = 125 x 0,01 + 124/121 = 2,2747934; varianza muestral = (Σr² - 249 x m²) / 248 = 2,2687444 / 248 = 0,0091482.
    // Días consecutivos: 249 días entre la primera y la última = 249 / 30,4375 = 8,18 meses, o sea 30,4375 ruedas por mes y A = 12 x 30,4375 = 365,25.
    // σ anual = √(0,0091482 x 365,25) = 1,82803; mensual = σ anual / √12 = 0,527681 -> 52,7681 %.
    const s = senalTendencia({ cierres: serie(250, (i) => (i % 2 === 1 ? 110 : 100)) });
    expect(D(s.valor!.volatilidadMensualPct).toDecimalPlaces(4).toString()).toBe("52.7681");
  });
  it("no depende de la escala del precio", () => {
    const a = senalTendencia({ cierres: serie(260, (i) => 100 + (i % 5)) });
    const b = senalTendencia({ cierres: serie(260, (i) => 2 * (100 + (i % 5))) });
    expect(Number(b.valor!.volatilidadMensualPct)).toBeCloseTo(Number(a.valor!.volatilidadMensualPct), 6);
  });
});

describe("señal 6 · entradas inválidas (defecto de quien llama)", () => {
  it("días repetidos o desordenados lanzan", () => {
    const rep = [...serie(250, () => 100)];
    rep[10] = rep[9]!;
    expect(() => senalTendencia({ cierres: rep })).toThrow(RangeError);
    const desordenada = [...serie(250, () => 100)].reverse();
    expect(() => senalTendencia({ cierres: desordenada })).toThrow(RangeError);
  });
  it("un día con formato pero que no existe (2026-13-45 o 2026-02-30) lanza, no da volatilidad 0 en silencio", () => {
    // El día malo va al final: así el orden ascendente se cumple y solo falla por no ser una fecha real.
    const conUltimo = (d: string) => serie(250, () => 100).map((c, k) => (k === 249 ? { ...c, dia: d } : c));
    expect(() => senalTendencia({ cierres: conUltimo("2026-13-45") })).toThrow(RangeError);
    expect(() => senalTendencia({ cierres: conUltimo("2026-09-31") })).toThrow(RangeError);
  });
  it("precios extremos que vuelven infinita la volatilidad lanzan, no escriben «NaN»", () => {
    const s = serie(250, (i) => (i === 100 ? "1e-400" : 100));
    expect(() => senalTendencia({ cierres: s })).toThrow(new RangeError("Tendencia: la volatilidad no es finita (precios extremos)."));
  });
  it("un precio 0 o negativo lanza", () => {
    expect(() => senalTendencia({ cierres: serie(250, (i) => (i === 100 ? 0 : 100)) })).toThrow(RangeError);
    expect(() => senalTendencia({ cierres: serie(250, (i) => (i === 100 ? -1 : 100)) })).toThrow(RangeError);
  });
});
