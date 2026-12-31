// @vitest-environment jsdom
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Esfera } from "@/pantallas/esfera/Esfera";
import { crearPaleta } from "@/pantallas/esfera/paleta";
import type { EstadoEsfera } from "@/pantallas/esfera/tipos";
import { contextoDoble } from "./apoyo/contexto-doble";

const ROJO = crearPaleta().halo[27];

let lienzo = contextoDoble();
let movimientoReducido = false;
const cuadros = new Map<number, FrameRequestCallback>();
const observando = new Set<object>();
const oyentes = new Set<string>();
let pedidos = 0;
let raiz: Root | null = null;

class Observador {
  observe() {
    observando.add(this);
  }

  disconnect() {
    observando.delete(this);
  }
}

/** Anota los oyentes que la esfera pone y quita en `destino`. */
function vigilar(destino: EventTarget, tipo: string) {
  vi.spyOn(destino, "addEventListener").mockImplementation((t) => void (t === tipo && oyentes.add(tipo)));
  vi.spyOn(destino, "removeEventListener").mockImplementation((t) => void (t === tipo && oyentes.delete(tipo)));
}

const getContext = vi.fn(() => lienzo.contexto);

beforeEach(() => {
  lienzo = contextoDoble();
  movimientoReducido = false;
  pedidos = 0;
  getContext.mockClear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class extends Observador {});
  vi.stubGlobal("IntersectionObserver", class extends Observador {});
  const medios = {
    get matches() {
      return movimientoReducido;
    },
    addEventListener: () => void oyentes.add("change"),
    removeEventListener: () => void oyentes.delete("change"),
  };
  vi.stubGlobal("matchMedia", () => medios);
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => (cuadros.set((pedidos += 1), fn), pedidos));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => void cuadros.delete(id));
  vigilar(window, "resize");
  vigilar(document, "visibilitychange");
  // jsdom no calcula tamaños ni trae lienzo 2D.
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(400);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(getContext as never);
});

afterEach(() => {
  desmontar();
  cuadros.clear();
  observando.clear();
  oyentes.clear();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function pintarEn(estado: EstadoEsfera, estricto = false) {
  if (!raiz) raiz = createRoot(document.body.appendChild(document.createElement("div")));
  const esfera = createElement(Esfera, { estado });
  act(() => raiz?.render(estricto ? createElement(StrictMode, null, esfera) : esfera));
}

function desmontar() {
  act(() => raiz?.unmount());
  raiz = null;
}

const colorDelHalo = () => lienzo.degradados.at(-1)?.paradas[2][1];

describe("montaje de la esfera", () => {
  test("montar deja un cuadro en curso y desmontar no deja cuadros ni oyentes", () => {
    pintarEn("calma");
    expect(cuadros.size).toBe(1);
    expect(observando.size).toBe(2);
    expect([...oyentes].sort()).toEqual(["change", "resize", "visibilitychange"]);

    desmontar();

    expect([cuadros.size, observando.size, oyentes.size]).toEqual([0, 0, 0]);
  });

  test("cambiar de estado no vuelve a montar el motor", () => {
    pintarEn("calma");
    pintarEn("alerta");
    pintarEn("pensando");

    expect(getContext).toHaveBeenCalledTimes(1);
    expect(pedidos).toBe(1);
  });

  test("un primer estado «alerta» llega al motor", () => {
    movimientoReducido = true;
    pintarEn("alerta");

    expect(colorDelHalo()).toBe(`rgba(${ROJO},0)`);
  });

  test("un cambio de estado posterior llega al mismo motor", () => {
    movimientoReducido = true;
    pintarEn("calma");
    expect(colorDelHalo()).not.toBe(`rgba(${ROJO},0)`);

    pintarEn("alerta");

    expect(colorDelHalo()).toBe(`rgba(${ROJO},0)`);
    expect(getContext).toHaveBeenCalledTimes(1);
  });

  test("con StrictMode queda un solo bucle y un solo juego de observadores", () => {
    pintarEn("calma", true);

    expect(cuadros.size).toBe(1);
    expect(observando.size).toBe(2);
    desmontar();
    expect([cuadros.size, observando.size, oyentes.size]).toEqual([0, 0, 0]);
  });
});
