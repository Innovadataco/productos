// @vitest-environment jsdom
/** El botón de pausa en «Ahora»: detiene la esfera sin esconder nada de lo que cambia. */
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ESCENARIOS } from "@/app/vitrina/ejemplos.ficticio";
import { PantallaAhora } from "@/pantallas/ahora/PantallaAhora";
import type { EstadoAhora } from "@/pantallas/contrato/ahora";
import { PantallaEntrada } from "@/pantallas/entrada/PantallaEntrada";

// Sin lienzo: el doble deja ver qué le pide la pantalla a la esfera.
vi.mock("@/pantallas/esfera/Esfera", () => ({
  Esfera: ({ estado, quieta }: { estado: string; quieta?: boolean }) =>
    createElement("i", { "data-esfera": estado, "data-quieta": String(quieta) }),
}));

let contenedor: HTMLDivElement;
let raiz: Root;
const nada = () => undefined;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe = nada; unobserve = nada; disconnect = nada });
  contenedor = document.body.appendChild(document.createElement("div"));
  raiz = createRoot(contenedor);
});

afterEach(() => {
  // La elección dura lo que la página: cada prueba la deja como la encontró.
  act(() => contenedor.querySelector<HTMLButtonElement>('[aria-label="Reanudar animación"]')?.click());
  act(() => raiz.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const pintarEn = (elemento: ReactElement) => act(() => raiz.render(elemento));
const mostrar = (estado: EstadoAhora) =>
  pintarEn(createElement(PantallaAhora, { estado, campoLibre: true, onPreguntar: nada, onReintentar: nada, onCambiarParte: nada }));
const pausa = () => contenedor.querySelector<HTMLButtonElement>("button[data-pausa]")!;
const tocarPausa = () => act(() => pausa().click());
const esfera = () => {
  const { esfera: estado, quieta } = contenedor.querySelector<HTMLElement>("[data-esfera]")!.dataset;
  return [estado, quieta];
};

describe("pausar y reanudar", () => {
  test("pausar pide la esfera quieta y reanudar la suelta", () => {
    mostrar(ESCENARIOS.calma);
    expect(esfera()).toEqual(["calma", "false"]);

    tocarPausa();
    expect(esfera()).toEqual(["calma", "true"]);
    expect(pausa().getAttribute("aria-label")).toBe("Reanudar animación");

    tocarPausa();
    expect(esfera()).toEqual(["calma", "false"]);
  });

  test("pausada, la alerta que llega cambia la esfera y sigue quieta", () => {
    mostrar(ESCENARIOS.calma);
    tocarPausa();

    mostrar(ESCENARIOS.alerta);

    expect(esfera()).toEqual(["alerta", "true"]);
    expect(contenedor.querySelector("main")!.dataset.nivel).toBe("alerta");
  });

  test("no pierde lo escrito ni mueve el foco", () => {
    mostrar(ESCENARIOS.calma);
    const campo = contenedor.querySelector("input")!;
    const asignar = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      asignar.call(campo, "A medio escribir");
      campo.dispatchEvent(new Event("input", { bubbles: true }));
      campo.focus();
    });

    tocarPausa();

    expect(contenedor.querySelector("input")).toBe(campo);
    expect(campo.value).toBe("A medio escribir");
    expect(document.activeElement).toBe(campo);
  });

  test("la elección pasa a otra pantalla sin guardarse en el navegador", () => {
    mostrar(ESCENARIOS.calma);
    tocarPausa();

    pintarEn(
      createElement(PantallaEntrada, {
        estado: { tipo: "entrar", esperando: false },
        equipo: "celular",
        onRegistrar: nada,
        onEntrar: nada,
        onContinuar: nada,
        onReintentar: nada,
        onSalir: () => undefined, onIr: nada,
      }),
    );

    expect(esfera()[1]).toBe("true");
    expect(pausa().getAttribute("aria-label")).toBe("Reanudar animación");
    expect([localStorage.length, sessionStorage.length, document.cookie]).toEqual([0, 0, ""]);
  });
});

describe("dónde va", () => {
  test("comparte la cabecera con el título, fuera de lo que se desplaza y antes en el orden de Tab", () => {
    mostrar(ESCENARIOS.alerta);
    const cabecera = contenedor.querySelector("main > header")!;
    const desplazable = contenedor.querySelector("main > [data-desplazable]")!;

    expect([...cabecera.querySelectorAll("h1, button[data-pausa]")].map((e) => e.tagName)).toEqual(["H1", "BUTTON"]);
    expect(desplazable.querySelector("h1, button[data-pausa]")).toBeNull();
    expect(desplazable.querySelector("[data-dice]")).not.toBeNull();
    expect(cabecera.compareDocumentPosition(desplazable)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});
