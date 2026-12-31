import { describe, expect, test } from "vitest";
import { crearBucle } from "@/pantallas/esfera/bucle";
import { entornoDoble } from "./apoyo/entorno-doble";

function montar() {
  const doble = entornoDoble();
  const horas: number[] = [];
  return { doble, horas, bucle: crearBucle(doble.entorno, (ms) => horas.push(ms)) };
}

describe("bucle de cuadros", () => {
  test("no pide nada hasta arrancar, y arrancar dos veces deja un solo cuadro en curso", () => {
    const { doble, bucle } = montar();
    expect(doble.pedidos()).toBe(0);

    bucle.arrancar();
    bucle.arrancar();

    expect(doble.pendientes()).toBe(1);
    expect(doble.pedidos()).toBe(1);
  });

  test("cada cuadro entrega su hora y pide el siguiente", () => {
    const { doble, horas, bucle } = montar();
    bucle.arrancar();

    doble.avanzar(16);
    doble.avanzar(16);

    expect(horas).toEqual([16, 32]);
    expect(doble.pendientes()).toBe(1);
  });

  test("parar cancela el cuadro en curso y se puede volver a arrancar", () => {
    const { doble, horas, bucle } = montar();
    bucle.arrancar();
    doble.avanzar(16);

    bucle.parar();
    bucle.parar();
    doble.avanzar(16);

    expect(doble.pendientes()).toBe(0);
    expect(horas).toEqual([16]);
    bucle.arrancar();
    expect(doble.pendientes()).toBe(1);
  });
});
