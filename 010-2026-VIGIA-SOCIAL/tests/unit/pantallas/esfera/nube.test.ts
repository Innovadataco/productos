import { describe, expect, test } from "vitest";
import { crearNube } from "@/pantallas/esfera/nube";
import { azarSembrado } from "./apoyo/azar-doble";

const DECIMAS = 10;

describe("nube de partículas", () => {
  test("con el mismo azar sale la misma nube, y con otro cambia la dispersión", () => {
    const a = crearNube(azarSembrado(7));
    const b = crearNube(azarSembrado(7));
    const c = crearNube(azarSembrado(8));

    expect(a.cantidad).toBe(3000);
    expect(b).toEqual(a);
    expect(c.dispersion).not.toEqual(a.dispersion);
  });

  test("todos los puntos están sobre la esfera de radio 1", () => {
    const { base, cantidad } = crearNube(azarSembrado());

    expect(cantidad).toBe(3000);
    let peor = 0;
    for (let i = 0; i < cantidad; i += 1) {
      peor = Math.max(peor, Math.abs(Math.hypot(base[3 * i], base[3 * i + 1], base[3 * i + 2]) - 1));
    }
    expect(peor).toBeLessThanOrEqual(1e-6);
  });

  test("las primeras 1.200 cubren toda la esfera: cada décima de altura tiene 120 ± 12", () => {
    const { base } = crearNube(azarSembrado());
    const porDecima = new Array<number>(DECIMAS).fill(0);

    for (let i = 0; i < 1200; i += 1) {
      porDecima[Math.min(DECIMAS - 1, Math.floor(((base[3 * i + 1] + 1) / 2) * DECIMAS))] += 1;
    }

    for (const cuantos of porDecima) {
      expect(cuantos).toBeGreaterThanOrEqual(108);
      expect(cuantos).toBeLessThanOrEqual(132);
    }
  });

  test("la dispersión queda entre 0,5 y 2,2 radios y el matiz entre 0 y 1", () => {
    const { dispersion, matiz, cantidad } = crearNube(azarSembrado());

    expect(matiz).toHaveLength(3000);
    for (let i = 0; i < cantidad; i += 1) {
      const largo = Math.hypot(dispersion[3 * i], dispersion[3 * i + 1], dispersion[3 * i + 2]);
      expect(largo).toBeGreaterThanOrEqual(0.5 - 1e-6);
      expect(largo).toBeLessThanOrEqual(2.2 + 1e-6);
      expect(matiz[i]).toBeGreaterThanOrEqual(0);
      expect(matiz[i]).toBeLessThanOrEqual(1);
    }
  });
});
