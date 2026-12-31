// @vitest-environment jsdom
/**
 * Botón de pausa de la esfera (WCAG 2.2.2): controlado, solo ícono, y la elección dura mientras la página esté abierta.
 * Que no aparezca con «reducir movimiento» lo decide su CSS: se prueba en el navegador (entrada-pausa.spec.ts).
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { PantallaEntrada } from "@/pantallas/entrada/PantallaEntrada";
import { BotonPausa } from "@/pantallas/esfera/BotonPausa";

const motor = vi.hoisted(() => ({ montar: vi.fn(), fijarQuieta: vi.fn() }));
vi.mock("@/pantallas/esfera/motor", () => ({
  montarEsfera: (_lienzo: unknown, _entorno: unknown, opciones: unknown) => {
    motor.montar(opciones);
    return { cambiar: vi.fn(), fijarQuieta: motor.fijarQuieta, desmontar: vi.fn() };
  },
}));
vi.mock("@/pantallas/esfera/entorno-navegador", () => ({ crearEntornoNavegador: () => ({}) }));

let contenedor: HTMLDivElement;
let raiz: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  contenedor = document.body.appendChild(document.createElement("div"));
  raiz = createRoot(contenedor);
});

afterEach(() => {
  act(() => raiz.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const pausa = () => contenedor.querySelector<HTMLButtonElement>("button[data-pausa]")!;
const nombre = () => pausa().getAttribute("aria-label");
const tocar = () => act(() => pausa().click());

describe("el botón, controlado", () => {
  const onCambiar = vi.fn();
  const pintar = (pausada: boolean) => act(() => raiz.render(createElement(BotonPausa, { pausada, onCambiar })));

  beforeEach(() => onCambiar.mockReset());

  test.each([
    [false, "Pausar animación", true],
    [true, "Reanudar animación", false],
  ])("con pausada=%s se llama «%s» y pide %s", (pausada, esperado, pide) => {
    pintar(pausada);
    expect(nombre()).toBe(esperado);

    tocar();

    expect(onCambiar.mock.calls).toEqual([[pide]]);
    expect(nombre()).toBe(esperado);
  });

  test("es solo un ícono oculto al lector: sin texto, sin aria-pressed y sin atributos style", () => {
    pintar(false);

    expect(pausa().type).toBe("button");
    expect(pausa().textContent).toBe("");
    expect(pausa().querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(pausa().hasAttribute("aria-pressed")).toBe(false);
    expect(contenedor.querySelector("[style]")).toBeNull();
  });
});

describe("la elección en las pantallas de entrada", () => {
  const acciones = { onRegistrar: vi.fn(), onEntrar: vi.fn(), onContinuar: vi.fn(), onReintentar: vi.fn(), onSalir: () => undefined, onIr: vi.fn() };
  const pantalla = (tipo: "entrar" | "celular_perdido") =>
    createElement(PantallaEntrada, {
      ...acciones,
      equipo: "celular",
      estado: tipo === "entrar" ? { tipo, esperando: false } : { tipo },
    });
  const mostrar = (tipo: "entrar" | "celular_perdido") => act(() => raiz.render(pantalla(tipo)));

  test("dura al cambiar de paso y al volver a montar, sin guardar nada en el navegador", () => {
    const guardar = vi.spyOn(Storage.prototype, "setItem");
    mostrar("entrar");
    expect(nombre()).toBe("Pausar animación");

    tocar();
    mostrar("celular_perdido");
    expect(nombre()).toBe("Reanudar animación");

    act(() => raiz.unmount());
    raiz = createRoot(contenedor);
    mostrar("entrar");
    expect(nombre()).toBe("Reanudar animación");

    tocar();
    expect(nombre()).toBe("Pausar animación");
    expect(guardar).not.toHaveBeenCalled();
    expect(document.cookie).toBe("");
  });

  test("pausar y reanudar llega a la esfera, y al volver a montar nace pausada", () => {
    mostrar("entrar");

    tocar();
    expect(motor.fijarQuieta.mock.calls.at(-1)).toEqual([true]);

    act(() => raiz.unmount());
    raiz = createRoot(contenedor);
    mostrar("entrar");
    expect(motor.montar.mock.calls.at(-1)).toEqual([{ quieta: true }]);

    tocar();
    expect(motor.fijarQuieta.mock.calls.at(-1)).toEqual([false]);
  });
});
