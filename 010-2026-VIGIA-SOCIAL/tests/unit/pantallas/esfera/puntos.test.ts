import { describe, expect, test } from "vitest";
import { ALCANCE } from "@/pantallas/esfera/parametros";
import { calcularMedidas } from "@/pantallas/esfera/medidas";
import { crearNube } from "@/pantallas/esfera/nube";
import { calcularPuntos, crearPuntos } from "@/pantallas/esfera/puntos";
import type { Forma, Medidas, Nube } from "@/pantallas/esfera/tipos";
import { azarSembrado } from "./apoyo/azar-doble";

const MEDIDAS: Medidas = { ancho: 400, alto: 800, densidad: 1, radio: 125, cx: 200, cy: 300 };
const QUIETA: Forma = { s: 0, habla: 0, forma: 1, t: 0, giro: 0 };

function nubeDe(puntos: readonly (readonly [number, number, number])[], dispersion = [0, 0, 0]): Nube {
  return {
    cantidad: puntos.length,
    base: Float32Array.from(puntos.flat()),
    dispersion: Float32Array.from(puntos.flatMap(() => dispersion)),
    matiz: Float32Array.from(puntos.map(() => 0.5)),
  };
}

function proyectar(nube: Nube, forma: Forma) {
  const destino = crearPuntos(nube.cantidad);
  calcularPuntos(nube, forma, MEDIDAS, nube.cantidad, destino);
  return destino;
}

describe("medidas", () => {
  test("radio y centro salen del ancho y el alto, y la densidad no pasa de 2", () => {
    const celular = calcularMedidas({ ancho: 375, alto: 800, densidad: 3 });
    expect(celular).toMatchObject({ ancho: 375, alto: 800, densidad: 2, cx: 187.5 });
    expect(celular.cy).toBeCloseTo(228, 10);
    expect(celular.radio).toBeCloseTo(123.75, 10);
  });

  test("en una pantalla ancha manda el tope de 480 o el alto, y sin densidad se usa 1", () => {
    expect(calcularMedidas({ ancho: 1400, alto: 2000, densidad: 0 }).radio).toBeCloseTo(158.4, 10);
    expect(calcularMedidas({ ancho: 1400, alto: 600, densidad: 0 })).toMatchObject({ densidad: 1 });
    expect(calcularMedidas({ ancho: 1400, alto: 600, densidad: 1 }).radio).toBeCloseTo(102, 10);
  });

  const ventana = { ancho: 390, alto: 664, densidad: 2 };

  test("si el texto deja sitio de sobra, queda como en el boceto", () => {
    expect(calcularMedidas({ ...ventana, zona: { techo: 60, piso: 430 } })).toEqual(calcularMedidas(ventana));
  });

  test.each([[60, 220], [60, 300], [104, 210]])("entre %i y %i cabe entera y no pasa del piso", (techo, piso) => {
    const { radio, cy } = calcularMedidas({ ...ventana, zona: { techo, piso } });

    expect(radio).toBeGreaterThan(30);
    expect(cy - radio * ALCANCE).toBeGreaterThanOrEqual(techo - 0.001);
    expect(cy + radio * ALCANCE).toBeLessThanOrEqual(piso + 0.001);
  });

  test("apenas apretada se achica, a la altura del boceto", () => {
    const { radio, cy } = calcularMedidas({ ...ventana, zona: { techo: 60, piso: 340 } });

    expect(radio).toBeLessThan(calcularMedidas(ventana).radio);
    expect(cy).toBe(calcularMedidas(ventana).cy);
    expect(cy + radio * ALCANCE).toBeLessThanOrEqual(340);
  });

  test("sin sitio no se dibuja: radio 0, nunca negativo", () => {
    expect(calcularMedidas({ ...ventana, zona: { techo: 60, piso: 60 } }).radio).toBe(0);
    expect(calcularMedidas({ ...ventana, zona: { techo: 60, piso: 20 } }).radio).toBe(0);
  });
});

describe("fórmula y proyección", () => {
  // Valores calculados aparte: n = 0,05·sen(1,76) = 0,0491 y k = 1 + n.
  test("un punto en calma da posición, lado, opacidad y tono calculados a mano", () => {
    const p = proyectar(nubeDe([[0.6, 0, 0.8]]), QUIETA);
    const k = 1 + 0.05 * Math.sin(1.76);
    const escala = 2.9 / (2.9 - 0.8 * 0.8 * k);

    expect(k).toBeCloseTo(1.049108, 6);
    expect(p.cantidad).toBe(1);
    expect(p.u[0]).toBeCloseTo(302.3889, 3);
    expect(p.v[0]).toBeCloseTo(300, 4);
    expect(p.lado[0]).toBeCloseTo(0.9 + 1.5 * escala, 4);
    expect(p.lado[0]).toBeCloseTo(2.85192, 4);
    expect(p.opacidad[0]).toBe(1);
    expect(p.tono[0]).toBe(2);
  });

  test("lo que queda más cerca se ve más grande y más opaco", () => {
    const p = proyectar(
      nubeDe([
        [0, 0, 1],
        [0, 0, -1],
      ]),
      QUIETA,
    );

    expect(p.lado[0]).toBeGreaterThan(p.lado[1]);
    expect(p.opacidad[0]).toBe(1);
    expect(p.opacidad[1]).toBeCloseTo(0.16, 6);
  });

  test("el giro es sobre el eje vertical", () => {
    const p = proyectar(nubeDe([[1, 0, 0]]), { ...QUIETA, giro: Math.PI / 2 });
    // x = 1 pasa a profundidad Z = -k: queda al centro y atrás.
    expect(p.u[0]).toBeCloseTo(200, 4);
    expect(p.opacidad[0]).toBeCloseTo(0.16, 6);
  });

  test("en alerta aparecen las puntas, y hablar mueve la superficie sin ellas", () => {
    const punto = nubeDe([[0.6, 0.48, 0.64]]);
    const calma = proyectar(punto, QUIETA);
    const alerta = proyectar(punto, { ...QUIETA, s: 0.85 });
    const hablando = proyectar(punto, { ...QUIETA, habla: 1 });

    expect(calma.u[0]).toBeCloseTo(299.7986, 3);
    expect(alerta.u[0]).toBeCloseTo(283.2776, 3);
    expect(hablando.u[0]).toBeCloseTo(312.511, 3);
  });

  test("con la nube sin juntar se suma la dispersión", () => {
    const p = proyectar(nubeDe([[0, 0, 0]], [1, 0, 0]), { ...QUIETA, forma: 0.5 });
    expect(p.u[0]).toBeCloseTo(262.5, 4);
  });

  test("omite lo que queda por delante de la profundidad máxima, sin dejar huecos", () => {
    const p = proyectar(
      nubeDe([
        [0, 0, 3.5],
        [0, 0, 1],
      ]),
      QUIETA,
    );

    expect(p.cantidad).toBe(1);
    expect(p.u[0]).toBeCloseTo(200, 4);
    expect(p.lado[0]).toBeGreaterThan(0.9);
  });

  test("solo calcula las primeras `limite` partículas", () => {
    const nube = crearNube(azarSembrado());
    const destino = crearPuntos(nube.cantidad);
    calcularPuntos(nube, QUIETA, MEDIDAS, 1200, destino);
    expect(destino.cantidad).toBe(1200);
  });

  test("tras 100 cuadros las memorias son las mismas y no hay NaN", () => {
    const nube = crearNube(azarSembrado());
    const destino = crearPuntos(nube.cantidad);
    const memorias = [destino.u, destino.v, destino.lado, destino.opacidad, destino.tono];

    for (let i = 0; i < 100; i += 1) {
      const forma = { s: (i % 10) / 10, habla: (i % 7) / 7, forma: i / 100, t: i / 60, giro: i / 30 };
      calcularPuntos(nube, forma, MEDIDAS, nube.cantidad, destino);
    }

    const despues = [destino.u, destino.v, destino.lado, destino.opacidad, destino.tono];
    despues.forEach((memoria, i) => expect(memoria).toBe(memorias[i]));
    expect(destino.cantidad).toBeGreaterThan(2900);
    expect(despues.every((memoria) => memoria.every(Number.isFinite))).toBe(true);
  });
});
