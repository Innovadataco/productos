import { describe, expect, test } from "vitest";
import { crearPaleta } from "@/pantallas/esfera/paleta";
import { type Cuadro, pintar } from "@/pantallas/esfera/pintar";
import { crearPuntos } from "@/pantallas/esfera/puntos";
import { contextoDoble } from "./apoyo/contexto-doble";

function cuadroCon(cambios: Partial<Cuadro> = {}): Cuadro {
  const puntos = crearPuntos(3);
  puntos.u.set([10, 20, 30]);
  puntos.v.set([11, 21, 31]);
  puntos.lado.set([1, 2, 3]);
  puntos.opacidad.set([0.25, 0.5, 1]);
  puntos.tono.set([0, 7, 3]);
  puntos.cantidad = 2;
  const medidas = { ancho: 400, alto: 800, densidad: 2, radio: 100, cx: 200, cy: 228 };
  return { medidas, paleta: crearPaleta(), s: 0, habla: 0, puntos, ...cambios };
}

describe("pintor", () => {
  test("pinta fondo, halo y solo los puntos del cuadro, con su color y opacidad", () => {
    const doble = contextoDoble();
    pintar(doble.contexto, cuadroCon());

    expect(doble.degradados).toHaveLength(1);
    expect(doble.rectangulos).toEqual([
      { x: 0, y: 0, ancho: 400, alto: 800, estilo: "#09090d", alfa: 1 },
      { x: 0, y: 0, ancho: 400, alto: 800, estilo: doble.degradados[0], alfa: 1 },
      { x: 10, y: 11, ancho: 1, alto: 1, estilo: "rgb(196,255,235)", alfa: 0.25 },
      { x: 20, y: 21, ancho: 2, alto: 2, estilo: "rgb(92,190,255)", alfa: 0.5 },
    ]);
    expect(doble.contexto.globalAlpha).toBe(1);
  });

  test("el halo sale del centro de la esfera y crece en opacidad al hablar", () => {
    const callada = contextoDoble();
    pintar(callada.contexto, cuadroCon());
    const hablando = contextoDoble();
    pintar(hablando.contexto, cuadroCon({ habla: 1 }));

    expect(callada.degradados[0].argumentos).toEqual([200, 228, 0, 200, 228, 210]);
    expect(callada.degradados[0].paradas).toEqual([
      [0, "rgba(20,120,160,0.5)"],
      [0.5, "rgba(20,120,160,0.15)"],
      [1, "rgba(20,120,160,0)"],
    ]);
    expect(hablando.degradados[0].paradas[0]).toEqual([0, "rgba(20,120,160,0.7)"]);
  });

  test("en alerta cambian el halo y los puntos", () => {
    const doble = contextoDoble();
    pintar(doble.contexto, cuadroCon({ s: 1 }));

    expect(doble.degradados[0].paradas[0][1]).toBe("rgba(230,30,70,0.5)");
    expect(doble.puntos().map((r) => r.estilo)).toEqual(["rgb(255,214,150)", "rgb(255,48,98)"]);
  });
});
