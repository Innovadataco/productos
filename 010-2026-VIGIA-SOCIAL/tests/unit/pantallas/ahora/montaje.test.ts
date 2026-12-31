// @vitest-environment jsdom
/** «Enviar» se activa cuando la pantalla ya está montada en el navegador, sin error de hidratación. */
import { act, createElement } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { ESCENARIOS } from "@/app/vitrina/ejemplos.ficticio";
import { PantallaAhora } from "@/pantallas/ahora/PantallaAhora";

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("lo del servidor se conecta sin errores y entonces «Enviar» queda activo", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  const consola = vi.spyOn(console, "error");
  const nada = () => undefined;
  const pantalla = createElement(PantallaAhora, {
    estado: ESCENARIOS.calma,
    onPreguntar: nada,
    onReintentar: nada,
    onCambiarParte: nada,
  });
  const contenedor = document.body.appendChild(document.createElement("div"));
  contenedor.innerHTML = renderToString(pantalla);
  const enviar = () => contenedor.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  expect(enviar().disabled).toBe(true);
  const errores = vi.fn();

  const raiz = await act(async () => hydrateRoot(contenedor, pantalla, { onRecoverableError: errores }));

  expect(enviar().disabled).toBe(false);
  expect(errores).not.toHaveBeenCalled();
  expect(consola).not.toHaveBeenCalled();
  act(() => raiz.unmount());
});
