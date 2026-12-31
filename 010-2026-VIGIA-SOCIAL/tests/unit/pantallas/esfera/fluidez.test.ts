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

  test("30 cuadros a 21 ms bajan a 1.200, y no antes del cuadro 30", () => {
    const antes = cuadros(crearFluidez(), 29, 21);
    expect(cuantosPuntos(antes)).toBe(3000);
    expect(cuantosPuntos(cuadros(antes, 1, 21))).toBe(1200);
  });

  test("a 20 ms exactos se queda en 3.000", () => {
    expect(cuantosPuntos(cuadros(crearFluidez(), 90, 20))).toBe(3000);
  });

  test("el promedio es por tandas de 30: una tanda lenta después de una rápida también baja", () => {
    const rapida = cuadros(crearFluidez(), 30, 16);
    expect(cuantosPuntos(cuadros(rapida, 30, 21))).toBe(1200);
  });

  test("al reanudar se descarta el primer cuadro: un salto de 5 s no baja", () => {
    const antes = pausarFluidez(cuadros(crearFluidez(), 15, 19));
    const despues = registrarCuadro(antes, 60_000);

    expect(despues.suma).toBe(antes.suma);
    expect(cuantosPuntos(cuadros(despues, 30, 19))).toBe(3000);
  });

  test("pausar borra la tanda a medias: hacen falta 30 cuadros nuevos para decidir", () => {
    const antes = pausarFluidez(cuadros(crearFluidez(), 29, 25));
    const despues = cuadros(registrarCuadro(antes, 60_000), 29, 25);

    expect(cuantosPuntos(despues)).toBe(3000);
    expect(cuantosPuntos(cuadros(despues, 1, 25))).toBe(1200);
  });

  test("cuadros de 300 ms sí bajan, y cada muestra cuenta como mucho 100 ms", () => {
    expect(cuadros(crearFluidez(), 29, 300).suma).toBe(2900);
    expect(cuantosPuntos(cuadros(crearFluidez(), 30, 300))).toBe(1200);
  });

  test("una vez reducida no vuelve a subir", () => {
    const lenta = cuadros(crearFluidez(), 30, 40);
    expect(cuantosPuntos(cuadros(pausarFluidez(lenta), 300, 8))).toBe(1200);
  });
});
