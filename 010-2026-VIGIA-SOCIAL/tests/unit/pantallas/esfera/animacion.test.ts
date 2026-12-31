import { describe, expect, test } from "vitest";
import { type Animacion, avanzar, cambiarEstado, crearAnimacion, estadoFinal } from "@/pantallas/esfera/animacion";

const CUADRO = 1 / 60;

function correr(inicio: Animacion, cuadros: number, dt = CUADRO): Animacion {
  return Array.from({ length: cuadros }).reduce<Animacion>((actual) => avanzar(actual, dt), inicio);
}

const enAlerta = () => cambiarEstado(crearAnimacion(), "alerta");

describe("animación", () => {
  test("empieza en calma, con la nube sin juntar y en silencio", () => {
    expect(crearAnimacion()).toMatchObject({ estado: "calma", s: 0, forma: 0, habla: 0, t: 0, giro: 0 });
  });

  test("un cuadro a 60 por segundo avanza lo calibrado en el boceto", () => {
    const uno = avanzar({ ...enAlerta(), habla: 1 }, CUADRO);

    expect(uno.s).toBeCloseTo(0.85 * 0.045, 12);
    expect(uno.forma).toBeCloseTo(0.05, 12);
    expect(uno.habla).toBeCloseTo(0.965, 12);
    expect(uno.t).toBeCloseTo(CUADRO, 12);
    expect(uno.giro).toBeCloseTo(uno.velocidad, 12);
  });

  test("dos pasos de 8 ms equivalen a uno de 16", () => {
    const inicio = { ...enAlerta(), habla: 1 };
    const dos = correr(inicio, 2, 0.008);
    const uno = avanzar(inicio, 0.016);

    expect(uno.s).toBeGreaterThan(0);
    expect(dos.s).toBeCloseTo(uno.s, 12);
    expect(dos.forma).toBeCloseTo(uno.forma, 12);
    expect(dos.habla).toBeCloseTo(uno.habla, 12);
    expect(dos.t).toBeCloseTo(uno.t, 12);
    expect(dos.giro).toBeCloseTo(uno.giro, 5);
  });

  test("en alerta llega a 0,85, junta la nube, gira más rápido y vuelve a 0 en calma", () => {
    const alerta = correr(enAlerta(), 900);
    expect(alerta.s).toBeCloseTo(0.85, 8);
    expect(alerta.forma).toBeCloseTo(1, 8);
    expect(alerta.velocidad).toBeCloseTo(0.0091, 8);

    const calma = correr(cambiarEstado(alerta, "calma"), 900);
    expect(calma.s).toBeCloseTo(0, 8);
    expect(calma.velocidad).toBeCloseTo(0.004, 8);
  });

  test("pensando no cambia el color: sigue hacia donde iba", () => {
    const aMedias = correr(enAlerta(), 10);
    const pensando = correr(cambiarEstado(aMedias, "pensando"), 900);

    expect(pensando.metaS).toBe(0.85);
    expect(pensando.s).toBeCloseTo(0.85, 8);
    expect(correr(cambiarEstado(crearAnimacion(), "pensando"), 60).s).toBe(0);
  });

  test("pensando sostiene el habla y al salir se apaga", () => {
    let actual = cambiarEstado(crearAnimacion(), "pensando");
    for (let i = 0; i < 120; i += 1) {
      actual = avanzar(actual, CUADRO);
      expect(actual.habla).toBeGreaterThanOrEqual(0.45 + 0.35 * Math.sin(actual.t * 5) - 1e-9);
      expect(actual.habla).toBeGreaterThan(0.09);
    }
    expect(correr(cambiarEstado(actual, "calma"), 300).habla).toBeLessThan(0.001);
  });

  test("un salto grande de tiempo se limita a 0,05 s y uno negativo no retrocede", () => {
    expect(avanzar(enAlerta(), 5).t).toBe(0.05);
    expect(avanzar(enAlerta(), 5)).toEqual(avanzar(enAlerta(), 0.05));
    expect(avanzar(enAlerta(), -1)).toEqual(avanzar(enAlerta(), 0));
  });

  test("no modifica la animación que recibe", () => {
    const inicio = Object.freeze(enAlerta());
    expect(avanzar(inicio, CUADRO)).not.toBe(inicio);
    expect(inicio.s).toBe(0);
  });

  test.each([
    ["calma", 0, 0],
    ["alerta", 0.85, 0],
    ["pensando", 0, 0.45],
  ] as const)("el cuadro fijo de %s ya muestra el final", (estado, s, habla) => {
    const fijo = estadoFinal(cambiarEstado(correr(crearAnimacion(), 5), estado));

    expect(fijo).toMatchObject({ estado, s, habla, forma: 1, t: 0, giro: 0 });
  });

  test("el cuadro fijo de pensando tras una alerta conserva el color de alerta", () => {
    expect(estadoFinal(cambiarEstado(enAlerta(), "pensando")).s).toBe(0.85);
  });
});
