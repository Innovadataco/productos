// @vitest-environment jsdom
/** Los avisos de la ventana: cuáles pasan y que se sueltan. */
import { expect, test, vi } from "vitest";
import { crearVentana } from "@/conexion/ahora/ventana";

const mostrada = (persisted: boolean) => Object.assign(new Event("pageshow"), { persisted });

test("avisa al volver la red, hasta que se suelta", () => {
  const avisar = vi.fn();
  const soltar = crearVentana(window).alVolverLaRed(avisar);

  window.dispatchEvent(new Event("online"));
  soltar();
  window.dispatchEvent(new Event("online"));

  expect(avisar).toHaveBeenCalledTimes(1);
});

test("avisa solo si la página vuelve de la memoria del navegador, hasta que se suelta", () => {
  const avisar = vi.fn();
  const soltar = crearVentana(window).alRestaurar(avisar);

  window.dispatchEvent(mostrada(false));
  expect(avisar).not.toHaveBeenCalled();
  window.dispatchEvent(mostrada(true));
  soltar();
  window.dispatchEvent(mostrada(true));

  expect(avisar).toHaveBeenCalledTimes(1);
});

test("avisa solo si el navegador va a guardar la página, hasta que se suelta", () => {
  const avisar = vi.fn();
  const alIrse = (persisted: boolean) => Object.assign(new Event("pagehide"), { persisted });
  const soltar = crearVentana(window).alCongelar(avisar);

  window.dispatchEvent(alIrse(false));
  expect(avisar).not.toHaveBeenCalled();
  window.dispatchEvent(alIrse(true));
  soltar();
  window.dispatchEvent(alIrse(true));

  expect(avisar).toHaveBeenCalledTimes(1);
});

test("dice cuánto hace que se abrió la página", () => {
  vi.spyOn(performance, "now").mockReturnValue(1234);

  expect(crearVentana(window).abiertaHace()).toBe(1234);
});
