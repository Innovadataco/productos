import { describe, expect, test } from "vitest";
import {
  puedeLeer,
  siguientePausa,
  type AjustesPausa,
  type EstadoPausa,
  type Evento,
} from "@/gasto/pausa";

const AHORA = new Date("2030-01-15T12:00:00.000Z");
const AJUSTES: AjustesPausa = { fallas: 3, inicialMin: 30, maximaMin: 360 };
const LIMPIO: EstadoPausa = { fallas: 0, hasta: null, motivo: null };

const enMin = (min: number) => new Date(AHORA.getTime() + min * 60_000);
const falla: Evento = { tipo: "falla", motivo: "caida" };
const espera = (min: number): Evento => ({ tipo: "espera", motivo: "limite", hasta: enMin(min) });
const paso = (e: EstadoPausa, ev: Evento, ahora = AHORA, a = AJUSTES) => siguientePausa(e, ev, ahora, a);
const pausado = (fallas: number, min: number): EstadoPausa => ({ fallas, hasta: enMin(min), motivo: "caida" });

describe("fallas seguidas", () => {
  test.each([1, 2])("con %i falla(s) no hay pausa", (n) => {
    let estado = LIMPIO;
    for (let i = 0; i < n; i++) estado = paso(estado, falla);
    expect(estado).toEqual({ fallas: n, hasta: null, motivo: null });
  });

  test("desde la tercera espera 30 min y el doble cada vez, hasta 360", () => {
    let estado = LIMPIO;
    let ahora = AHORA;
    const minutos: number[] = [];
    for (let i = 0; i < 8; i++) {
      estado = paso(estado, falla, ahora);
      if (!estado.hasta) continue;
      minutos.push((estado.hasta.getTime() - ahora.getTime()) / 60_000);
      ahora = estado.hasta;
    }
    expect(minutos).toEqual([30, 60, 120, 240, 360, 360]);
  });

  test("guarda el motivo de la falla", () => {
    const estado = paso(pausado(2, -1), { tipo: "falla", motivo: "rechazo" });
    expect(estado).toEqual({ fallas: 3, hasta: enMin(30), motivo: "rechazo" });
  });

  test("los ajustes mandan", () => {
    const a = { fallas: 1, inicialMin: 5, maximaMin: 7 };
    const primera = paso(LIMPIO, falla, AHORA, a);
    expect(primera.hasta).toEqual(enMin(5));
    expect(paso(primera, falla, AHORA, a).hasta).toEqual(enMin(7));
  });

  test("la cuenta se satura en 1000", () => {
    const estado = paso(pausado(1_000, -1), falla);
    expect(estado.fallas).toBe(1_000);
    expect(estado.hasta).toEqual(enMin(360));
  });

  test("una espera nueva no acorta una pausa vigente más larga", () => {
    const vigente: EstadoPausa = { fallas: 2, hasta: enMin(300), motivo: "sin_creditos" };
    expect(paso(vigente, falla)).toEqual({ fallas: 3, hasta: enMin(300), motivo: "sin_creditos" });
  });

  test("por debajo del umbral conserva la pausa vigente", () => {
    const vigente: EstadoPausa = { fallas: 0, hasta: enMin(10), motivo: "limite" };
    expect(paso(vigente, falla)).toEqual({ fallas: 1, hasta: enMin(10), motivo: "limite" });
  });

  test("por debajo del umbral descarta la pausa vencida", () => {
    const vencida: EstadoPausa = { fallas: 0, hasta: enMin(-10), motivo: "limite" };
    expect(paso(vencida, falla)).toEqual({ fallas: 1, hasta: null, motivo: null });
  });
});

describe("espera pedida", () => {
  test("conserva las fallas", () => {
    expect(paso(pausado(2, -1), espera(45))).toEqual({ fallas: 2, hasta: enMin(45), motivo: "limite" });
  });

  test("recorta a la espera máxima desde ahora", () => {
    expect(paso(LIMPIO, espera(100_000)).hasta).toEqual(enMin(360));
  });

  test("no acorta una pausa vigente más larga", () => {
    expect(paso(pausado(5, 120), espera(15))).toEqual(pausado(5, 120));
  });

  test("alarga una pausa vigente más corta", () => {
    expect(paso(pausado(3, 15), espera(60))).toEqual({ fallas: 3, hasta: enMin(60), motivo: "limite" });
  });

  test.each([0, -5])("una fecha que ya pasó (%i min) no crea pausa", (min) => {
    expect(paso(LIMPIO, espera(min))).toEqual(LIMPIO);
  });

  test("una fecha inválida lanza", () => {
    const ev: Evento = { tipo: "espera", motivo: "limite", hasta: new Date("nada") };
    expect(() => paso(LIMPIO, ev)).toThrow(RangeError);
  });
});

describe("ciclo bueno y neutro", () => {
  test("un ciclo bueno vuelve a cero", () => {
    expect(paso(pausado(7, 200), { tipo: "ciclo_bueno" })).toEqual(LIMPIO);
  });

  test("neutro no cambia nada", () => {
    expect(paso(pausado(4, 20), { tipo: "neutro" })).toEqual(pausado(4, 20));
    expect(paso(pausado(4, -20), { tipo: "neutro" })).toEqual(pausado(4, -20));
  });
});

describe("inmutabilidad", () => {
  const eventos: Evento[] = [falla, espera(5), { tipo: "neutro" }, { tipo: "ciclo_bueno" }];

  test.each(eventos)("$tipo devuelve un estado congelado y no toca el de entrada", (ev) => {
    const entrada = Object.freeze(pausado(4, 500));
    const salida = paso(entrada, ev);
    expect(Object.isFrozen(salida)).toBe(true);
    expect(salida).not.toBe(entrada);
    expect(entrada).toEqual(pausado(4, 500));
    salida.hasta?.setTime(0);
    expect(entrada.hasta).toEqual(enMin(500));
  });
});

describe("validación", () => {
  const malos = [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY];
  const casos = (["fallas", "inicialMin", "maximaMin"] as const).flatMap((c) => malos.map((v) => [c, v] as const));

  test.each(casos)("el ajuste %s = %s lanza", (campo, valor) => {
    expect(() => paso(LIMPIO, falla, AHORA, { ...AJUSTES, [campo]: valor })).toThrow(RangeError);
  });

  test("unas fallas por encima de la saturación lanzan: la pausa nunca se abriría", () => {
    expect(() => paso(LIMPIO, falla, AHORA, { ...AJUSTES, fallas: 1_001 })).toThrow(RangeError);
    expect(paso(pausado(999, -1), falla, AHORA, { ...AJUSTES, fallas: 1_000 }).hasta).toEqual(enMin(30));
  });

  test("la inicial mayor que la máxima lanza", () => {
    expect(() => paso(LIMPIO, falla, AHORA, { ...AJUSTES, inicialMin: 361 })).toThrow(RangeError);
  });

  test("la inicial igual a la máxima vale", () => {
    expect(paso(pausado(2, -1), falla, AHORA, { ...AJUSTES, inicialMin: 360 }).hasta).toEqual(enMin(360));
  });

  test("un «ahora» inválido lanza", () => {
    expect(() => paso(LIMPIO, falla, new Date("nada"))).toThrow(RangeError);
    expect(() => puedeLeer(LIMPIO, new Date("nada"))).toThrow(RangeError);
  });
});

describe("puedeLeer", () => {
  test("sin pausa se puede", () => {
    expect(puedeLeer(LIMPIO, AHORA)).toBe(true);
  });

  test.each([
    [1, false],
    [0, true],
    [-1, true],
  ])("con la pausa a %i min de ahora: %s", (min, esperado) => {
    expect(puedeLeer(pausado(3, min), AHORA)).toBe(esperado);
  });

  test("un milisegundo antes todavía no", () => {
    expect(puedeLeer(pausado(3, 0), new Date(AHORA.getTime() - 1))).toBe(false);
  });
});
