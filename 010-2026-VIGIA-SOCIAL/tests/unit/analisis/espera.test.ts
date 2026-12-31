import { describe, expect, test } from "vitest";
import { duracionDelTurno, esperaDelCiclo, proximoIntento } from "@/analisis/espera";

const AHORA = new Date("2030-05-10T12:00:00.000Z");
const MINUTO = 60_000;
const NO_ENTEROS_POSITIVOS = [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, undefined, null, "1000"];

describe("próximo intento de una mención", () => {
  test.each([
    [1, 1],
    [2, 4],
    [3, 4],
    [Number.MAX_SAFE_INTEGER, 4],
  ])("tras %i fallos espera %i min", (fallos, minutos) => {
    const ahora = new Date(AHORA);
    expect(proximoIntento(fallos, ahora)).toEqual(new Date(AHORA.getTime() + minutos * MINUTO));
    expect(ahora).toEqual(AHORA);
  });

  test.each(NO_ENTEROS_POSITIVOS)("un conteo que no sirve (%s) lanza", (fallos) => {
    expect(() => proximoIntento(fallos as number, AHORA)).toThrow(RangeError);
  });
});

describe("espera del ciclo con el modelo caído", () => {
  test("empieza en 30 s, se duplica y para en 5 min", () => {
    expect([1, 2, 3, 4, 5, 6].map(esperaDelCiclo)).toEqual([30_000, 60_000, 120_000, 240_000, 300_000, 300_000]);
  });

  test.each([1_000, 5_000, Number.MAX_SAFE_INTEGER])("no desborda con %i paradas", (paradas) => {
    expect(esperaDelCiclo(paradas)).toBe(300_000);
  });

  test.each(NO_ENTEROS_POSITIVOS)("un conteo que no sirve (%s) lanza", (paradas) => {
    expect(() => esperaDelCiclo(paradas as number)).toThrow(RangeError);
  });
});

describe("duración del turno", () => {
  test("con el plazo de 60 s son 180 s", () => {
    expect(duracionDelTurno(60_000)).toBe(180_000);
  });

  test("de 1 a 300 s siempre supera dos plazos", () => {
    const plazos = Array.from({ length: 300 }, (_, i) => (i + 1) * 1_000);
    expect(plazos.filter((plazo) => !(duracionDelTurno(plazo) > 2 * plazo))).toEqual([]);
  });

  test.each(NO_ENTEROS_POSITIVOS)("un plazo que no sirve (%s) lanza", (plazo) => {
    expect(() => duracionDelTurno(plazo as number)).toThrow(RangeError);
  });
});
