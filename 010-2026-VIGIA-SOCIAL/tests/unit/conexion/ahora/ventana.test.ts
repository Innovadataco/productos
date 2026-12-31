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

test("dice cuánto hace que se abrió la página, también si el equipo durmió y su cronómetro no", () => {
  vi.useFakeTimers({ now: performance.timeOrigin + 5000, toFake: ["Date"] });
  const cronometro = vi.spyOn(performance, "now").mockReturnValue(9000);
  expect(crearVentana(window).abiertaHace()).toBe(9000);

  cronometro.mockReturnValue(1000);
  expect(crearVentana(window).abiertaHace()).toBeCloseTo(5000, -1);
  vi.useRealTimers();
});

test("al salir avisa a las otras pestañas, no a la propia, hasta que se suelta", async () => {
  const [propia, otra] = [crearVentana(window), crearVentana(window)];
  const [aviso, propio] = [vi.fn(), vi.fn()];
  const soltarPropia = propia.alSalirEnOtra(propio);
  const soltar = otra.alSalirEnOtra(aviso);

  propia.avisarSalida();
  await vi.waitFor(() => expect(aviso).toHaveBeenCalledTimes(1));
  expect(propio).not.toHaveBeenCalled();
  soltar();
  propia.avisarSalida();
  await new Promise((seguir) => setTimeout(seguir, 50));

  expect(aviso).toHaveBeenCalledTimes(1);
  soltarPropia();
});

test("sin ese medio en el navegador, no falla", () => {
  vi.stubGlobal("BroadcastChannel", undefined);
  const ventana = crearVentana(window);

  expect(() => (ventana.alSalirEnOtra(() => undefined)(), ventana.avisarSalida())).not.toThrow();
  vi.unstubAllGlobals();
});
