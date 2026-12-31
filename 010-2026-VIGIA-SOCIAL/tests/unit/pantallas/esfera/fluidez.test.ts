import { describe, expect, test } from "vitest";
import { crearFluidez, cuantosPuntos, type Fluidez, pausarFluidez, registrarCuadro } from "@/pantallas/esfera/fluidez";

/** Registra `intervalos` cuadros separados `ms`, a partir del último (o desde 0 si es el primero). */
function cuadros(inicio: Fluidez, intervalos: number, ms: number): Fluidez {
  let actual = inicio.anterior === null ? registrarCuadro(inicio, 0) : inicio;
  for (let i = 0; i < intervalos; i += 1) actual = registrarCuadro(actual, (actual.anterior ?? 0) + ms);
  return actual;
}

describe("fluidez", () => {
  test("empieza con 3.000 puntos", () => {
    expect(cuantosPuntos(crearFluidez())).toBe(3000);
  });

  test("dos tandas de 30 a 21 ms bajan a 1.200, y no antes del cuadro 60", () => {
    const antes = cuadros(crearFluidez(), 59, 21);
    expect(cuantosPuntos(antes)).toBe(3000);
    expect(cuantosPuntos(cuadros(antes, 1, 21))).toBe(1200);
  });

  test("a 20 ms exactos se queda en 3.000", () => {
    expect(cuantosPuntos(cuadros(crearFluidez(), 90, 20))).toBe(3000);
  });

  test("el promedio es por tandas de 30: dos lentas después de una rápida también bajan", () => {
    const rapida = cuadros(crearFluidez(), 30, 16);
    expect(cuantosPuntos(cuadros(rapida, 60, 21))).toBe(1200);
  });

  test("dos tirones de 100 ms al arrancar y luego 16 ms: se queda en 3.000", () => {
    const tirones = cuadros(crearFluidez(), 2, 100);
    expect(cuantosPuntos(cuadros(tirones, 300, 16))).toBe(3000);
  });

  test("lenta, buena, lenta: la tanda buena reinicia la cuenta", () => {
    const tandas = cuadros(cuadros(cuadros(crearFluidez(), 30, 25), 30, 16), 30, 25);

    expect(cuantosPuntos(tandas)).toBe(3000);
    expect(cuantosPuntos(cuadros(tandas, 30, 25))).toBe(1200);
  });

  test("al pausar se borra también la tanda lenta ya contada: una pausa no es evidencia de lentitud", () => {
    const una = pausarFluidez(cuadros(crearFluidez(), 30, 25));
    const otra = cuadros(registrarCuadro(una, 60_000), 30, 25);

    expect(cuantosPuntos(otra)).toBe(3000);
  });

  test("al reanudar se descarta el primer cuadro: un salto de 5 s no baja", () => {
    const antes = pausarFluidez(cuadros(crearFluidez(), 15, 19));
    const despues = registrarCuadro(antes, 60_000);

    expect(despues.suma).toBe(antes.suma);
    expect(cuantosPuntos(cuadros(despues, 30, 19))).toBe(3000);
  });

  test("pausar borra la tanda a medias: hacen falta 30 cuadros nuevos para decidir", () => {
    const antes = pausarFluidez(cuadros(crearFluidez(), 29, 25));
    const despues = cuadros(registrarCuadro(antes, 60_000), 59, 25);

    expect(cuantosPuntos(despues)).toBe(3000);
    expect(cuantosPuntos(cuadros(despues, 1, 25))).toBe(1200);
  });

  test("cuadros de 300 ms sí bajan, y cada muestra cuenta como mucho 100 ms", () => {
    expect(cuadros(crearFluidez(), 29, 300).suma).toBe(2900);
    expect(cuantosPuntos(cuadros(crearFluidez(), 60, 300))).toBe(1200);
  });

  test("una vez reducida no vuelve a subir", () => {
    const lenta = cuadros(crearFluidez(), 60, 40);
    expect(cuantosPuntos(cuadros(pausarFluidez(lenta), 300, 8))).toBe(1200);
  });
});
