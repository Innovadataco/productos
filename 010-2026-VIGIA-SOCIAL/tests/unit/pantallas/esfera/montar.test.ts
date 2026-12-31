import { describe, expect, test } from "vitest";
import { montarEsfera } from "@/pantallas/esfera/motor";
import { contextoDoble } from "./apoyo/contexto-doble";
import { entornoDoble } from "./apoyo/entorno-doble";

describe("montarEsfera", () => {
  test("con contexto 2D queda pendiente del entorno y pinta", () => {
    const lienzo = contextoDoble();
    const doble = entornoDoble();

    const motor = montarEsfera(lienzo.lienzo, doble.entorno);
    doble.avanzar();

    expect(lienzo.puntos().length).toBeGreaterThan(0);
    motor.desmontar();
    expect(doble.oyentes()).toBe(0);
  });

  test("sin contexto 2D no lanza y devuelve un motor inerte", () => {
    const doble = entornoDoble();
    const lienzo = { width: 300, height: 150, getContext: () => null };

    const motor = montarEsfera(lienzo, doble.entorno);

    expect(() => {
      motor.cambiar("alerta");
      motor.desmontar();
    }).not.toThrow();
    expect([doble.pedidos(), doble.oyentes()]).toEqual([0, 0]);
    expect([lienzo.width, lienzo.height]).toEqual([300, 150]);
  });
});
