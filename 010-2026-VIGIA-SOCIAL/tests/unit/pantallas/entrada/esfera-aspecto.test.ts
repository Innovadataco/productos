/** E1 y E2: la esfera admite un tono y una forma recogida para las pantallas de entrada. Todo es opcional. */
import { describe, expect, test } from "vitest";
import { type Animacion, avanzar, cambiarEstado, crearAnimacion, estadoFinal } from "@/pantallas/esfera/animacion";
import { crearMotor } from "@/pantallas/esfera/motor";
import { calcularPuntos, crearPuntos } from "@/pantallas/esfera/puntos";
import type { Forma, Medidas, Nube } from "@/pantallas/esfera/tipos";
import { azarSembrado } from "../esfera/apoyo/azar-doble";
import { contextoDoble } from "../esfera/apoyo/contexto-doble";
import { entornoDoble } from "../esfera/apoyo/entorno-doble";

const CUADRO = 1 / 60;
const MEDIDAS: Medidas = { ancho: 400, alto: 800, densidad: 1, radio: 125, cx: 200, cy: 300 };
const QUIETA: Forma = { s: 0, habla: 0, forma: 1, t: 0, giro: 0 };

const correr = (inicio: Animacion, cuadros: number): Animacion =>
  Array.from({ length: cuadros }).reduce<Animacion>((actual) => avanzar(actual, CUADRO), inicio);

describe("tono", () => {
  test.each([
    ["reposo", 0],
    ["orienta", 0.16],
    ["tropiezo", 0.3],
  ] as const)("en calma, %s lleva el color hacia %s", (tono, meta) => {
    expect(cambiarEstado(crearAnimacion(), "calma", { tono }).metaS).toBe(meta);
  });

  test("sin aspecto queda igual que antes", () => {
    const conTono = cambiarEstado(crearAnimacion(), "calma", { tono: "tropiezo" });

    expect(cambiarEstado(conTono, "calma").metaS).toBe(0);
    expect(cambiarEstado(crearAnimacion(), "alerta").metaS).toBe(0.85);
  });

  test("en alerta el tono no cuenta", () => {
    expect(cambiarEstado(crearAnimacion(), "alerta", { tono: "orienta" }).metaS).toBe(0.85);
  });

  test("pensando conserva el color que traía, aunque el aspecto diga otra cosa", () => {
    const tropiezo = cambiarEstado(crearAnimacion(), "calma", { tono: "tropiezo" });

    expect(cambiarEstado(tropiezo, "pensando").metaS).toBe(0.3);
    expect(cambiarEstado(tropiezo, "pensando", { tono: "orienta" }).metaS).toBe(0.3);
  });
});

function nubeDe(x: number, y: number, z: number): Nube {
  return {
    cantidad: 1,
    base: Float32Array.of(x, y, z),
    dispersion: Float32Array.of(0, 0, 0),
    matiz: Float32Array.of(0.5),
  };
}

function proyectar(forma: Forma) {
  const destino = crearPuntos(1);
  calcularPuntos(nubeDe(0.6, 0, 0.8), forma, MEDIDAS, 1, destino);
  return destino;
}

const recogida = (actual: Animacion) => cambiarEstado(actual, "calma", { recogida: true });

describe("forma recogida", () => {
  test("recogida del todo, el radio baja un 28 % y se apaga el relieve", () => {
    expect(proyectar({ ...QUIETA, recogida: 1 }).u[0]).toBeCloseTo(269.292, 3);
  });

  test("sin el campo, el punto queda donde estaba", () => {
    expect(proyectar(QUIETA).u[0]).toBeCloseTo(302.3889, 3);
  });

  test("se recoge poco a poco, con suavizado de 0,06 por cuadro", () => {
    const uno = avanzar(recogida(crearAnimacion()), CUADRO);

    expect(uno.recogida).toBeCloseTo(0.06, 12);
    expect(correr(uno, 900).recogida).toBeCloseTo(1, 8);
  });

  test("al soltarla vuelve a 0", () => {
    const junta = correr(recogida(crearAnimacion()), 900);

    expect(correr(cambiarEstado(junta, "calma"), 900).recogida).toBeCloseTo(0, 8);
  });

  test("el cuadro fijo ya sale recogido", () => {
    expect(estadoFinal(recogida(crearAnimacion())).recogida).toBe(1);
    expect(estadoFinal(crearAnimacion()).recogida).toBe(0);
  });
});

describe("motor con «reducir movimiento»", () => {
  function montar() {
    const lienzo = contextoDoble();
    const doble = entornoDoble();
    doble.cambiar({ reducir: true });
    const motor = crearMotor({ lienzo: lienzo.lienzo, contexto: lienzo.contexto, entorno: doble.entorno, azar: azarSembrado() });
    lienzo.limpiar();
    return { lienzo, motor };
  }

  test.each([
    ["el tono", { tono: "tropiezo" }],
    ["la forma", { recogida: true }],
  ] as const)("cambiar solo %s redibuja una vez", (_, aspecto) => {
    const { lienzo, motor } = montar();

    motor.cambiar("calma", aspecto);
    expect(lienzo.degradados).toHaveLength(1);

    lienzo.limpiar();
    motor.cambiar("calma", aspecto);
    expect(lienzo.degradados).toHaveLength(0);
  });
});
