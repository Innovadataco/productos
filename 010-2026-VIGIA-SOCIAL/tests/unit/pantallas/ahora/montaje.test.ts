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

/** Pinta como el servidor y deja hacer algo antes de que React se conecte. */
async function conectar(antes: (contenedor: HTMLDivElement) => void = () => undefined) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  const consola = vi.spyOn(console, "error");
  const onPreguntar = vi.fn();
  const nada = () => undefined;
  const pantalla = createElement(PantallaAhora, {
    campoLibre: true,
    estado: ESCENARIOS.calma,
    onPreguntar,
    onReintentar: nada,
    onCambiarParte: nada,
  });
  const contenedor = document.body.appendChild(document.createElement("div"));
  contenedor.innerHTML = renderToString(pantalla);
  antes(contenedor);
  const errores = vi.fn();
  const raiz = await act(async () => hydrateRoot(contenedor, pantalla, { onRecoverableError: errores }));
  const enviar = contenedor.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const campo = contenedor.querySelector("input")!;
  const sinErrores = () => {
    expect(errores).not.toHaveBeenCalled();
    expect(consola).not.toHaveBeenCalled();
  };
  return { raiz, enviar, campo, onPreguntar, sinErrores };
}

test("lo del servidor se conecta sin errores y entonces «Enviar» queda activo", async () => {
  const { raiz, enviar, sinErrores } = await conectar((contenedor) => {
    expect(contenedor.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
  });

  expect(enviar.disabled).toBe(false);
  sinErrores();
  act(() => raiz.unmount());
});

test("lo escrito antes de conectar se conserva y se puede enviar", async () => {
  const { raiz, enviar, campo, onPreguntar, sinErrores } = await conectar((contenedor) => {
    contenedor.querySelector("input")!.value = "¿Qué pasó hoy?";
  });

  expect(campo.value).toBe("¿Qué pasó hoy?");
  act(() => enviar.click());

  expect(onPreguntar.mock.calls).toEqual([[{ origen: "escrita", texto: "¿Qué pasó hoy?" }]]);
  expect(campo.value).toBe("");
  sinErrores();
  act(() => raiz.unmount());
});
