import { describe, expect, test } from "vitest";
import { alTocarFreno, frenado, modoDe, trasSondeo, type EstadoFreno } from "@/gasto/freno";
import type { EstadoPausa } from "@/gasto/pausa";

const AHORA = new Date("2030-01-02T10:00:00.000Z");
const enMin = (min: number, base = AHORA) => new Date(base.getTime() + min * 60_000);
const PAUSA = { fallas: 3, inicialMin: 30, maximaMin: 360 };
const AJUSTES = { pausa: PAUSA, limiteDudosoMicroUsd: 500_000 };
const LIMPIA: EstadoPausa = { fallas: 0, hasta: null, motivo: null };
const pausa = (fallas: number, min: number): EstadoPausa => ({ fallas, hasta: enMin(min), motivo: "caida" });
const freno = (min: number, sondeos = 0): EstadoFreno => ({ dia: "2030-01-02", sondeos, proximo: enMin(min) });
const modo = (p: EstadoPausa, f: EstadoFreno | null, dudoso: number, ahora = AHORA) =>
  modoDe({ pausa: p, freno: f }, dudoso, ahora, AJUSTES);

describe("freno", () => {
  test.each([
    [499_999, false],
    [500_000, true],
    [500_001, true],
  ])("con %i dudosos: %s", (dudoso, esperado) => {
    expect(frenado(dudoso, 500_000)).toBe(esperado);
  });

  test("al tocar el freno, el primer sondeo espera la inicial", () => {
    expect(alTocarFreno(null, AHORA, PAUSA)).toEqual(freno(30));
  });

  test("si ya estaba tocado hoy no se mueve", () => {
    expect(alTocarFreno(freno(5, 2), AHORA, PAUSA)).toEqual(freno(5, 2));
  });

  test("el de ayer no cuenta", () => {
    const ayer = { dia: "2030-01-01", sondeos: 4, proximo: enMin(500) };
    expect(alTocarFreno(ayer, AHORA, PAUSA)).toEqual(freno(30));
  });

  test("cada sondeo dobla la espera hasta la máxima", () => {
    let estado = alTocarFreno(null, AHORA, PAUSA);
    const minutos: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      estado = trasSondeo(estado, AHORA, PAUSA);
      minutos.push((estado.proximo.getTime() - AHORA.getTime()) / 60_000);
    }
    expect(minutos).toEqual([60, 120, 240, 360, 360]);
    expect(estado.sondeos).toBe(5);
    expect(Object.isFrozen(estado)).toBe(true);
  });
});

describe("modoDe", () => {
  test("sin pausa ni freno es normal", () => {
    expect(modo(LIMPIA, null, 0)).toEqual({ modo: "normal", motivo: null, hasta: null });
  });

  test("con fallas bajo el umbral sigue normal", () => {
    expect(modo({ fallas: 2, hasta: null, motivo: null }, null, 0).modo).toBe("normal");
  });

  test("en pausa se espera, con su motivo", () => {
    expect(modo(pausa(3, 10), null, 0)).toEqual({ modo: "esperar", motivo: "caida", hasta: enMin(10) });
  });

  test("tras una pausa por fallas sale sondeo", () => {
    expect(modo(pausa(3, 0), null, 0)).toEqual({ modo: "sondeo", motivo: "caida", hasta: null });
  });

  test("tras una espera sin fallas sale normal", () => {
    expect(modo({ fallas: 0, hasta: enMin(-1), motivo: "limite" }, null, 0).modo).toBe("normal");
  });

  test("con freno se espera al próximo sondeo", () => {
    expect(modo(LIMPIA, freno(20), 500_000)).toEqual({ modo: "esperar", motivo: "freno", hasta: enMin(20) });
    expect(modo(LIMPIA, null, 500_000)).toEqual({ modo: "esperar", motivo: "freno", hasta: enMin(30) });
  });

  test("con freno, llegada la hora, solo sondeo", () => {
    expect(modo(LIMPIA, freno(0), 500_000)).toEqual({ modo: "sondeo", motivo: "freno", hasta: null });
  });

  test("manda la espera que termine más tarde", () => {
    expect(modo(pausa(3, 90), freno(20), 500_000)).toEqual({ modo: "esperar", motivo: "caida", hasta: enMin(90) });
    expect(modo(pausa(3, 10), freno(20), 500_000)).toEqual({ modo: "esperar", motivo: "freno", hasta: enMin(20) });
    expect(modo(pausa(3, 10), freno(-1), 500_000)).toEqual({ modo: "esperar", motivo: "caida", hasta: enMin(10) });
  });

  test("el freno no pasa del día UTC", () => {
    const medianoche = new Date("2030-01-03T00:00:00.000Z");
    expect(modo(LIMPIA, freno(2_000), 500_000).hasta).toEqual(medianoche);
    expect(modo(LIMPIA, freno(2_000), 0, medianoche).modo).toBe("normal");
  });

  test.each([0, -1, 1.5, Number.NaN])("un límite de %s lanza", (limiteDudosoMicroUsd) => {
    const estado = { pausa: LIMPIA, freno: null };
    expect(() => modoDe(estado, 0, AHORA, { pausa: PAUSA, limiteDudosoMicroUsd })).toThrow(RangeError);
  });
});
