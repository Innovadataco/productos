// @vitest-environment jsdom
/** El texto lleva fondo opaco solo cuando puede cruzarse con la esfera. */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { PantallaEntrada } from "@/pantallas/entrada/PantallaEntrada";
import { cruzaLaEsfera } from "@/pantallas/entrada/velo";

vi.mock("@/pantallas/esfera/motor", () => ({ montarEsfera: () => ({ cambiar: vi.fn(), fijarQuieta: vi.fn(), desmontar: vi.fn() }) }));
vi.mock("@/pantallas/esfera/entorno-navegador", () => ({ crearEntornoNavegador: () => ({}) }));

describe("cuándo se cruzan", () => {
  // En 375x812 la esfera tiene el centro en 231 y radio 124: llega a 386. En 640x400, a 199.
  test.each([
    [375, 812, 516, false],
    [375, 812, 387, false],
    [375, 812, 385, true],
    [640, 400, 200, false],
    [640, 400, 150, true],
    [320, 812, 72, true],
  ])("ventana %ix%i con el texto en %i: %s", (ancho, alto, tope, cruza) => {
    expect(cruzaLaEsfera(tope, { ancho, alto })).toBe(cruza);
  });
});

describe("en la pantalla", () => {
  let contenedor: HTMLDivElement;
  let raiz: Root;
  let medir: () => void;
  const desconectar = vi.fn();
  const observados: Element[] = [];
  let tope = 500;
  let desplazado = 0;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("innerWidth", 375);
    vi.stubGlobal("innerHeight", 812);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(avisar: () => void) {
          medir = () => act(avisar);
        }
        observe = (el: Element) => void observados.push(el);
        disconnect = desconectar;
      },
    );
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => ({ top: tope }) as DOMRect);
    vi.spyOn(Element.prototype, "scrollTop", "get").mockImplementation(() => desplazado);
    contenedor = document.body.appendChild(document.createElement("div"));
    raiz = createRoot(contenedor);
    const acciones = { onRegistrar: vi.fn(), onEntrar: vi.fn(), onContinuar: vi.fn(), onReintentar: vi.fn(), onSalir: vi.fn(), onIr: vi.fn() };
    act(() => raiz.render(createElement(PantallaEntrada, { ...acciones, equipo: "celular", estado: { tipo: "dentro" } })));
  });

  afterEach(() => {
    act(() => raiz.unmount());
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    observados.length = 0;
    desconectar.mockReset();
    tope = 500;
    desplazado = 0;
  });

  const velado = () => contenedor.querySelector("h1")!.parentElement!.hasAttribute("data-velo");

  test("pone y quita el velo cuando cambian las medidas", () => {
    medir();
    expect(velado()).toBe(false);

    tope = 200;
    medir();
    expect(velado()).toBe(true);

    tope = 500;
    medir();
    expect(velado()).toBe(false);
  });

  test("cuenta dónde empieza el texto sin desplazar, no dónde quedó al desplazarse", () => {
    tope = 100;
    desplazado = 400;

    medir();

    expect(velado()).toBe(false);
  });

  test("vigila el texto y su área, y al desmontar deja de hacerlo", () => {
    const area = contenedor.querySelector("[data-desplazable]");
    const texto = contenedor.querySelector("h1")!.parentElement;
    expect(observados).toEqual([area, texto]);

    act(() => raiz.unmount());

    expect(desconectar).toHaveBeenCalled();
  });
});
