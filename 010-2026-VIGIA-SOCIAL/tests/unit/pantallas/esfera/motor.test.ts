import { describe, expect, test } from "vitest";
import { calcularMedidas } from "@/pantallas/esfera/medidas";
import { crearMotor } from "@/pantallas/esfera/motor";
import { crearNube } from "@/pantallas/esfera/nube";
import { crearPaleta } from "@/pantallas/esfera/paleta";
import { calcularPuntos, crearPuntos } from "@/pantallas/esfera/puntos";
import { azarSembrado } from "./apoyo/azar-doble";
import { contextoDoble } from "./apoyo/contexto-doble";
import { entornoDoble } from "./apoyo/entorno-doble";

const PALETA = crearPaleta();
const PASO_ALERTA = 27;

function montar(condiciones: Parameters<ReturnType<typeof entornoDoble>["cambiar"]>[0] = {}) {
  const lienzo = contextoDoble();
  const doble = entornoDoble();
  doble.cambiar(condiciones);
  const motor = crearMotor({ lienzo: lienzo.lienzo, contexto: lienzo.contexto, entorno: doble.entorno, azar: azarSembrado() });
  const correr = (cuadros: number, ms = 16) => {
    for (let i = 0; i < cuadros; i += 1) {
      lienzo.limpiar();
      doble.avanzar(ms);
    }
  };
  return { lienzo, doble, motor, correr };
}

/** Lo que debe verse en el cuadro fijo: nube junta, sin giro ni habla, con el color `s`. */
function cuadroEsperado(s: number) {
  const nube = crearNube(azarSembrado());
  const puntos = crearPuntos(nube.cantidad);
  const medidas = calcularMedidas({ ancho: 400, alto: 800, densidad: 2 });
  calcularPuntos(nube, { s, habla: 0, forma: 1, t: 0, giro: 0 }, medidas, nube.cantidad, puntos);
  return Array.from(puntos.u.subarray(0, puntos.cantidad));
}

const coloresDe = (rectangulos: readonly { estilo: unknown }[]) => new Set(rectangulos.map((r) => r.estilo));

describe("motor: cuadros y tamaño", () => {
  test("ajusta el lienzo a la densidad y pinta 3.000 puntos y un degradado por cuadro", () => {
    const { lienzo, doble, correr } = montar();
    expect(doble.pendientes()).toBe(1);

    correr(5);

    expect([lienzo.lienzo.width, lienzo.lienzo.height]).toEqual([800, 1600]);
    expect(lienzo.transformaciones.at(-1)).toEqual([2, 0, 0, 2, 0, 0]);
    expect(lienzo.puntos()).toHaveLength(3000);
    expect(lienzo.degradados).toHaveLength(1);
    expect(doble.pendientes()).toBe(1);
  });

  test("con medida 0 no pinta ni pide cuadros, y arranca cuando llega el tamaño", () => {
    const { lienzo, doble, correr } = montar({ ancho: 0 });

    expect(doble.pedidos()).toBe(0);
    expect(lienzo.rectangulos).toHaveLength(0);
    doble.cambiar({ ancho: 400 });
    correr(1);
    expect(lienzo.puntos()).toHaveLength(3000);
  });

  test("con cuadros lentos pasa a 1.200 puntos", () => {
    const { lienzo, correr } = montar();
    correr(31, 25);
    correr(1, 25);
    expect(lienzo.puntos()).toHaveLength(1200);
  });
});

describe("motor: cambio de tamaño con animación", () => {
  test("redibuja de inmediato, sin avanzar la animación ni pedir otro cuadro", () => {
    const { lienzo, doble, correr } = montar();
    correr(3);
    const antes = lienzo.puntos().map((r) => r.x);
    const pedidos = doble.pedidos();

    lienzo.limpiar();
    doble.cambiar({ ancho: 300 });
    expect(lienzo.puntos()).toHaveLength(3000);
    lienzo.limpiar();
    doble.cambiar({ ancho: 400 });

    expect(lienzo.puntos().map((r) => r.x)).toEqual(antes);
    expect(doble.pedidos()).toBe(pedidos);
    expect(doble.pendientes()).toBe(1);
  });

  test("si el tamaño no cambia, o no se ve, no dibuja fuera de su cuadro", () => {
    const { lienzo, doble, correr } = montar();
    correr(2);
    lienzo.limpiar();

    doble.cambiar({});
    doble.cambiar({ seVe: false });
    doble.cambiar({ ancho: 300 });

    expect(lienzo.rectangulos).toHaveLength(0);
  });
});

describe("motor: visibilidad", () => {
  test("sin verse desde el principio no pide ningún cuadro", () => {
    const { lienzo, doble } = montar({ seVe: false });

    expect(doble.pedidos()).toBe(0);
    expect(lienzo.rectangulos).toHaveLength(0);
    doble.cambiar({ seVe: true });
    expect(doble.pendientes()).toBe(1);
  });

  test("al ocultarse cancela y al volver deja un solo cuadro en curso", () => {
    const { lienzo, doble, correr } = montar();
    correr(2);

    doble.cambiar({ seVe: false });
    expect(doble.pendientes()).toBe(0);
    correr(3);
    expect(lienzo.rectangulos).toHaveLength(0);

    doble.cambiar({ seVe: true });
    doble.cambiar({});
    expect(doble.pendientes()).toBe(1);
  });

  test("la pausa no cuenta como un cuadro lento", () => {
    const { lienzo, doble, correr } = montar();
    correr(16, 19);
    doble.cambiar({ seVe: false });
    doble.avanzar(60_000);
    doble.cambiar({ seVe: true });

    correr(20, 19);

    expect(lienzo.puntos()).toHaveLength(3000);
  });
});

describe("motor: estados", () => {
  test("cambiar de estado lleva el color poco a poco, sin pedir otro bucle", () => {
    const { lienzo, doble, motor, correr } = montar();
    correr(2);

    motor.cambiar("alerta");
    expect(doble.pendientes()).toBe(1);
    correr(1);
    expect(lienzo.degradados[0].paradas[2][1]).not.toBe("rgba(230,30,70,0)");
    correr(300);
    expect(lienzo.degradados[0].paradas[2][1]).toBe(`rgba(${PALETA.halo[PASO_ALERTA]},0)`);
  });

  test("pensando no cambia el color", () => {
    const { lienzo, motor, correr } = montar();
    motor.cambiar("pensando");
    correr(120);
    expect(lienzo.degradados[0].paradas[2][1]).toBe("rgba(20,120,160,0)");
  });
});

describe("motor: reducir movimiento", () => {
  test("dibuja un solo cuadro fijo con la nube ya junta y no pide cuadros", () => {
    const { lienzo, doble } = montar({ reducir: true });

    expect(doble.pedidos()).toBe(0);
    expect(lienzo.degradados).toHaveLength(1);
    expect(lienzo.puntos().map((r) => r.x)).toEqual(cuadroEsperado(0));
  });

  test("al cambiar de estado dibuja otro cuadro que ya muestra el color y la forma finales", () => {
    const { lienzo, doble, motor } = montar({ reducir: true });
    lienzo.limpiar();

    motor.cambiar("alerta");

    expect(doble.pedidos()).toBe(0);
    expect(lienzo.degradados).toHaveLength(1);
    expect(lienzo.puntos().map((r) => r.x)).toEqual(cuadroEsperado(0.85));
    expect([...coloresDe(lienzo.puntos())].every((c) => PALETA.puntos[PASO_ALERTA].includes(c as string))).toBe(true);
    lienzo.limpiar();
    motor.cambiar("alerta");
    expect(lienzo.rectangulos).toHaveLength(0);
  });

  test("al cambiar el tamaño vuelve a dibujar el cuadro fijo", () => {
    const { lienzo, doble } = montar({ reducir: true });
    lienzo.limpiar();

    doble.cambiar({ ancho: 300 });

    expect(lienzo.lienzo.width).toBe(600);
    expect(lienzo.puntos()).toHaveLength(3000);
  });

  test("activarlo detiene el movimiento y desactivarlo lo reanuda", () => {
    const { lienzo, doble, correr } = montar();
    correr(2);

    lienzo.limpiar();
    doble.cambiar({ reducir: true });
    expect(doble.pendientes()).toBe(0);
    expect(lienzo.degradados).toHaveLength(1);

    doble.cambiar({ reducir: false });
    expect(doble.pendientes()).toBe(1);
  });
});

describe("motor: desmontar", () => {
  test("cancela el cuadro, suelta el aviso y después no hace nada", () => {
    const { lienzo, doble, motor, correr } = montar();
    correr(1);
    expect(doble.oyentes()).toBe(1);

    motor.desmontar();
    motor.desmontar();
    lienzo.limpiar();
    doble.cambiar({ reducir: true });
    motor.cambiar("alerta");

    expect(doble.pendientes()).toBe(0);
    expect(doble.oyentes()).toBe(0);
    expect(lienzo.rectangulos).toHaveLength(0);
  });
});
