// @vitest-environment jsdom
import { act, Activity, createElement, StrictMode } from "react";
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
/** Pares (tipo, función) puestos y aún sin quitar. */
const oyentes: [string, unknown][] = [];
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

const poner = (tipo: string, fn: unknown) => void oyentes.push([tipo, fn]);

function quitar(tipo: string, fn: unknown): void {
  const i = oyentes.findIndex(([t, f]) => t === tipo && f === fn);
  if (i >= 0) oyentes.splice(i, 1);
}

const tipos = () => oyentes.map(([tipo]) => tipo).sort();

/** Anota los oyentes que la esfera pone y quita en `destino`. */
function vigilar(destino: EventTarget, tipo: string) {
  vi.spyOn(destino, "addEventListener").mockImplementation((t, fn) => void (t === tipo && poner(t, fn)));
  vi.spyOn(destino, "removeEventListener").mockImplementation((t, fn) => void (t === tipo && quitar(t, fn)));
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
    addEventListener: poner,
    removeEventListener: quitar,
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
  oyentes.length = 0;
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function pintarEn(estado: EstadoEsfera, estricto = false, quieta?: boolean) {
  if (!raiz) raiz = createRoot(document.body.appendChild(document.createElement("div")));
  const esfera = createElement(Esfera, { estado, quieta });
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
    expect(tipos()).toEqual(["change", "resize", "visibilitychange"]);

    desmontar();

    expect([cuadros.size, observando.size, oyentes.length]).toEqual([0, 0, 0]);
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
    expect(tipos()).toEqual(["change", "resize", "visibilitychange"]);
    desmontar();
    expect([cuadros.size, observando.size, oyentes.length]).toEqual([0, 0, 0]);
  });

  test("con StrictMode y «reducir movimiento», «alerta» llega al motor que sobrevive", () => {
    movimientoReducido = true;
    pintarEn("alerta", true);
    lienzo.limpiar();

    // Solo el motor que sigue montado tiene oyente: es él quien redibuja.
    for (const [tipo, fn] of oyentes) if (tipo === "resize") (fn as () => void)();

    expect(lienzo.degradados).toHaveLength(1);
    expect(colorDelHalo()).toBe(`rgba(${ROJO},0)`);
  });

  test.each([false, true])("nacida quieta no pide ni un cuadro de animación (StrictMode: %s)", (estricto) => {
    pintarEn("alerta", estricto, true);

    expect(pedidos).toBe(0);
    expect(colorDelHalo()).toBe(`rgba(${ROJO},0)`);
  });

  test("cambiar `quieta` para y sigue el mismo motor", () => {
    pintarEn("calma");
    pintarEn("calma", false, true);
    expect(cuadros.size).toBe(0);

    pintarEn("calma", false, false);

    expect(cuadros.size).toBe(1);
    expect(getContext).toHaveBeenCalledTimes(1);
  });
});

describe("montaje: pruebas aplazadas", () => {
  /** La esfera dentro de `Activity`, que desmonta sus efectos al ocultar y los vuelve a montar al mostrar. */
  function pintarOculta(mode: "visible" | "hidden", quieta: boolean) {
    if (!raiz) raiz = createRoot(document.body.appendChild(document.createElement("div")));
    const esfera = createElement(Esfera, { estado: "calma", quieta });
    act(() => raiz?.render(createElement(Activity, { mode, children: esfera })));
  }

  test.each([
    [false, true, 0],
    [true, false, 1],
  ])("si `quieta` pasa de %s a %s estando oculta, al volver manda el valor nuevo", (antes, despues, enCurso) => {
    pintarOculta("visible", antes);
    pintarOculta("hidden", antes);
    pintarOculta("hidden", despues);

    pintarOculta("visible", despues);

    expect(cuadros.size).toBe(enCurso);
  });

  test("con StrictMode de verdad se monta dos veces y se suelta una", () => {
    const creados = vi.spyOn(Observador.prototype, "observe");
    const soltados = vi.spyOn(Observador.prototype, "disconnect");

    pintarEn("calma", true);

    // Dos observadores por montaje (tamaño e intersección).
    expect(getContext).toHaveBeenCalledTimes(2);
    expect(creados).toHaveBeenCalledTimes(4);
    expect(soltados).toHaveBeenCalledTimes(2);
    expect(observando.size).toBe(2);
  });

  const avisar = (evento: string) => {
    for (const [tipo, fn] of oyentes) if (tipo === evento) (fn as () => void)();
  };

  test.each([false, true])("si solo cambia el alto de la ventana se redibuja con la medida nueva (quieta: %s)", (quieta) => {
    pintarEn("calma", false, quieta);
    lienzo.limpiar();

    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(500);
    act(() => avisar("resize"));

    expect(document.querySelector("canvas")?.height).toBeGreaterThan(0);
    expect(lienzo.degradados).toHaveLength(1);
    expect(lienzo.degradados[0].argumentos[1]).toBeCloseTo(500 * 0.285, 8);
  });

  test("al restaurarse el contexto 2D vuelve a escalar y a dibujar, también quieta", () => {
    pintarEn("calma", false, true);
    lienzo.limpiar();
    lienzo.transformaciones.length = 0;

    act(() => void document.querySelector("canvas")!.dispatchEvent(new Event("contextrestored")));

    expect(lienzo.degradados).toHaveLength(1);
    expect(lienzo.transformaciones).toHaveLength(1);
  });

  test("al desmontar deja de escuchar la restauración", () => {
    pintarEn("calma", false, true);
    const canvas = document.querySelector("canvas")!;
    const quitado = vi.spyOn(canvas, "removeEventListener");

    desmontar();

    expect(quitado.mock.calls.map(([tipo]) => tipo)).toContain("contextrestored");
  });
});
