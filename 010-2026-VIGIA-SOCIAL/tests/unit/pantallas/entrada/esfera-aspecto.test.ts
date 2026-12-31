/** E1 y E2: la esfera admite un tono y una forma recogida para las pantallas de entrada. Todo es opcional. */
import { describe, expect, test } from "vitest";
import { type Animacion, avanzar, cambiarEstado, crearAnimacion, estadoFinal } from "@/pantallas/esfera/animacion";
import { crearMotor } from "@/pantallas/esfera/motor";
import { crearNube } from "@/pantallas/esfera/nube";
import { crearPaleta } from "@/pantallas/esfera/paleta";
import { pintar } from "@/pantallas/esfera/pintar";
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
    ["orienta", 0.3],
    ["tropiezo", 0.55],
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

    expect(cambiarEstado(tropiezo, "pensando").metaS).toBe(0.55);
    expect(cambiarEstado(tropiezo, "pensando", { tono: "orienta" }).metaS).toBe(0.55);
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

/**
 * «Liso»: la esfera de los tropiezos como la dibuja BOCETO-4-ENTRADA. Sin puntas ni perspectiva, puntos pequeños y
 * tenues, menos puntos y sus colores. Los valores salen de las fórmulas del boceto, calculados a mano.
 */
const TROPIEZO: Forma = { ...QUIETA, s: 0.55 };

function uno(forma: Forma) {
  const destino = crearPuntos(1);
  calcularPuntos(nubeDe(0.6, 0.48, 0.64), forma, MEDIDAS, 1, destino);
  return destino;
}

function nubeEntera(forma: Forma, limite = 3000) {
  const nube = crearNube(azarSembrado());
  const destino = crearPuntos(nube.cantidad);
  calcularPuntos(nube, forma, MEDIDAS, limite, destino);
  const lejos = Array.from({ length: destino.cantidad }, (_, i) => Math.hypot(destino.u[i] - 200, destino.v[i] - 300));
  return { destino, lejos: Math.max(...lejos) };
}

describe("tono liso en orienta y tropiezo", () => {
  test.each([
    ["calma", "reposo", 0],
    ["calma", "orienta", 1],
    ["calma", "tropiezo", 1],
    ["alerta", "tropiezo", 0],
  ] as const)("en %s con %s, la meta de liso es %i", (estado, tono, meta) => {
    expect(cambiarEstado(crearAnimacion(), estado, { tono }).metaLiso).toBe(meta);
  });

  test("pensando sigue liso si venía liso", () => {
    const tropiezo = cambiarEstado(crearAnimacion(), "calma", { tono: "tropiezo" });

    expect(cambiarEstado(tropiezo, "pensando").metaLiso).toBe(1);
  });

  test("el punto queda donde lo pone el boceto, pequeño, tenue y con su matiz", () => {
    const p = uno({ ...TROPIEZO, liso: 1 });

    expect(p.u[0]).toBeCloseTo(275.146, 2);
    expect(p.lado[0]).toBeCloseTo(1.7668, 3);
    expect(p.opacidad[0]).toBeCloseTo(0.8529, 3);
    expect(p.tono[0]).toBe(4);
  });

  test("con liso 0 o sin el campo, el punto es el mismo de antes", () => {
    expect(uno({ ...TROPIEZO, liso: 0 })).toEqual(uno(TROPIEZO));
  });

  test("sin puntas: ningún punto se aleja más que el rizo del boceto", () => {
    const techo = 125 * (1 + 0.05 + 0.55 * 0.12) + 0.01;

    expect(nubeEntera({ ...TROPIEZO, liso: 1 }).lejos).toBeLessThanOrEqual(techo);
    expect(nubeEntera(TROPIEZO).lejos).toBeGreaterThan(techo * 1.3);
  });

  test("dibuja los 1.600 puntos del boceto, y nunca más de los que permite la fluidez", () => {
    expect(nubeEntera({ ...TROPIEZO, liso: 1 }).destino.cantidad).toBe(1600);
    expect(nubeEntera({ ...TROPIEZO, liso: 1 }, 1200).destino.cantidad).toBe(1200);
    expect(nubeEntera(TROPIEZO).destino.cantidad).toBeGreaterThan(2900);
  });

  test("las puntas vuelven con suavidad al pasar de tropiezo a alerta", () => {
    const enTropiezo = correr(cambiarEstado(crearAnimacion(), "calma", { tono: "tropiezo" }), 900);
    expect(enTropiezo.liso).toBeCloseTo(1, 8);

    const alerta = cambiarEstado(enTropiezo, "alerta");

    expect(avanzar(alerta, CUADRO).liso).toBeCloseTo(0.9, 8);
    expect(correr(alerta, 900).liso).toBeCloseTo(0, 8);
  });

  test("el cuadro fijo ya sale liso", () => {
    expect(estadoFinal(cambiarEstado(crearAnimacion(), "calma", { tono: "orienta" })).liso).toBe(1);
    expect(estadoFinal(crearAnimacion()).liso).toBe(0);
  });

  test.each([
    [undefined, "rgb(229,232,187)", "rgb(184,110,167)"],
    [1, "rgb(170,80,161)", "rgb(202,208,196)"],
  ])("con liso %s pinta sus colores", (liso, primero, ultimo) => {
    const doble = contextoDoble();
    const puntos = crearPuntos(2);
    puntos.u.set([10, 20]);
    puntos.v.set([10, 20]);
    puntos.tono.set([0, 7]);
    puntos.cantidad = 2;
    const medidas = { ...MEDIDAS };

    pintar(doble.contexto, { medidas, paleta: crearPaleta(), s: 0.55, habla: 0, liso, puntos });

    expect(doble.puntos().map((r) => r.estilo)).toEqual([primero, ultimo]);
  });

  test("el motor entrega al pintor los colores lisos", () => {
    const lienzo = contextoDoble();
    const doble = entornoDoble();
    doble.cambiar({ reducir: true });
    const motor = crearMotor({ lienzo: lienzo.lienzo, contexto: lienzo.contexto, entorno: doble.entorno, azar: azarSembrado() });
    lienzo.limpiar();

    motor.cambiar("calma", { tono: "tropiezo" });

    const { lisos } = crearPaleta();
    const validos = new Set(lisos[lisos.length - 1][18]);
    expect(lienzo.puntos()).toHaveLength(1600);
    expect(lienzo.puntos().every((r) => validos.has(r.estilo as string))).toBe(true);
  });
});
