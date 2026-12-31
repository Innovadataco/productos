import { describe, expect, test } from "vitest";
import { crearPaleta, pasoDe } from "@/pantallas/esfera/paleta";

describe("paleta precalculada", () => {
  test("son 33 pasos de 8 tonos, con un color de halo por paso", () => {
    const paleta = crearPaleta();

    expect(paleta.puntos).toHaveLength(33);
    expect(paleta.puntos.every((tonos) => tonos.length === 8)).toBe(true);
    expect(paleta.halo).toHaveLength(33);
  });

  test("va de los colores de calma a los de alerta", () => {
    const { puntos, halo } = crearPaleta();

    expect(puntos[0][0]).toBe("rgb(196,255,235)");
    expect(puntos[0][7]).toBe("rgb(92,190,255)");
    expect(puntos[32][0]).toBe("rgb(255,214,150)");
    expect(puntos[32][7]).toBe("rgb(255,48,98)");
    expect(halo[0]).toBe("20,120,160");
    expect(halo[32]).toBe("230,30,70");
  });

  test.each([
    [0, 0],
    [0.5, 16],
    [0.85, 27],
    [1, 32],
    [-1, 0],
    [2, 32],
  ])("s = %f cae en el paso %i", (s, paso) => {
    expect(pasoDe(s)).toBe(paso);
  });
});
