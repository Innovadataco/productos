/** F4: si la página se ve, y cuándo avisa. */
import { describe, expect, test, vi } from "vitest";
import { crearVisibilidad } from "@/conexion/entrada/visibilidad";
import { crearOyentes } from "./navegador-falso";

function montar() {
  const ventana = crearOyentes();
  const documento = { ...crearOyentes(), visibilityState: "visible" as DocumentVisibilityState };
  const avisar = vi.fn();
  const visibilidad = crearVisibilidad(ventana, documento);
  return { ventana, documento, avisar, visibilidad };
}

describe("visibilidad", () => {
  test("visible solo si el documento lo está", () => {
    const { documento, visibilidad } = montar();
    expect(visibilidad.visible()).toBe(true);

    documento.visibilityState = "hidden";

    expect(visibilidad.visible()).toBe(false);
  });

  test("avisa al cambiar la visibilidad", () => {
    const { documento, avisar, visibilidad } = montar();
    visibilidad.alCambiar(avisar);

    documento.emitir("visibilitychange");

    expect(avisar).toHaveBeenCalledTimes(1);
  });

  test.each([
    [true, 1],
    [false, 0],
  ])("`pageshow` con persisted=%s avisa %i veces", (persisted, veces) => {
    const { ventana, avisar, visibilidad } = montar();
    visibilidad.alCambiar(avisar);

    ventana.emitir("pageshow", { persisted });

    expect(avisar).toHaveBeenCalledTimes(veces);
  });

  test("dejar de oír lo quita todo", () => {
    const { ventana, documento, avisar, visibilidad } = montar();

    visibilidad.alCambiar(avisar)();

    expect([ventana.cuantos(), documento.cuantos()]).toEqual([0, 0]);
  });
});
